import { describe, expect, it, vi } from "vitest";
import { formatHlc, type Envelope } from "../domain/index.ts";
import type { FinalRejection, StoredEvent, SyncResponse } from "../contracts/index.ts";
import { runSync } from "./sync-commands.ts";
import type { SyncRound } from "./event-store.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

const event = (counter: number): Envelope => ({
  id: formatHlc(1_800_000_000_000, counter, "phone001"),
  type: "goal.voided",
  version: 1,
  actorId,
  occurredAt: "2026-12-06T10:00:00+01:00",
  payload: { goalId: `g${counter}` },
});

type Record = { event: Envelope; serverSeq?: number; rejected?: FinalRejection };

/** The device log as the sync adapter sees it, in memory. */
function memoryStore(
  events: Envelope[],
  start: { logId?: string | null; cursor?: number; serverSeq?: boolean } = {},
) {
  const records = new Map<string, Record>(
    events.map((entry, index) => [
      entry.id,
      { event: entry, ...(start.serverSeq ? { serverSeq: index + 1 } : {}) },
    ]),
  );

  const applied: { acknowledged: number; pulled: readonly StoredEvent[]; cursor: number }[] = [];
  let cursor = start.cursor ?? 0;
  let logId = start.logId ?? null;

  return {
    records,
    applied,
    add: (entry: Envelope) => records.set(entry.id, { event: entry }),
    store: {
      position: async () => ({
        cursor,
        cursorId:
          [...records.values()].find((record) => cursor && record.serverSeq === cursor)?.event.id ??
          null,
      }),
      logId: async () => logId,
      adoptLog: async (next: string, reset: boolean) => {
        logId = next;

        if (!reset) return;
        cursor = 0;

        for (const record of records.values()) delete record.serverSeq;
      },
      pending: async (limit: number, skip: ReadonlySet<string> = new Set()) =>
        [...records.values()]
          .filter(
            (record) =>
              record.serverSeq === undefined && !record.rejected && !skip.has(record.event.id),
          )
          .map((record) => record.event)
          .slice(0, limit),
      applySync: async ({ acknowledged, rejected, pulled, cursor: next }: SyncRound) => {
        for (const ack of acknowledged) records.get(ack.id)!.serverSeq = ack.serverSeq;

        for (const rejection of rejected) records.get(rejection.id)!.rejected = rejection.reason;
        applied.push({ acknowledged: acknowledged.length, pulled, cursor: next });
        cursor = next;

        return { added: pulled.length, retried: 0 };
      },
    },
  };
}

type Pushed = { expectedUserId: string; cursor: number; cursorId?: string; push: Envelope[] };

const answer = (extra: Partial<SyncResponse> = {}): SyncResponse => ({
  logId: "log-a",
  acknowledged: [],
  rejected: [],
  events: [],
  cursor: 0,
  hasMore: false,
  serverTime: 1,
  ...extra,
});

/** A fake server: `reply` sees each parsed request and returns a response. */
function server(reply: (request: Pushed) => Response) {
  const requests: Pushed[] = [];

  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const request: Pushed = JSON.parse(typeof init?.body === "string" ? init.body : "null");
    requests.push(request);

    return reply(request);
  });

  return { send, requests };
}

/** Acknowledge pushed events with increasing sequence numbers, unless `reject` names a reason. */
function acknowledging(
  logId = "log-a",
  reject: (entry: Envelope) => SyncResponse["rejected"][number]["reason"] | null = () => null,
) {
  let seq = 0;

  return (request: Pushed) => {
    const rejected = request.push.flatMap((entry) => {
      const reason = reject(entry);

      return reason ? [{ id: entry.id, reason }] : [];
    });

    const acknowledged = request.push
      .filter((entry) => !reject(entry))
      .map((entry) => ({ id: entry.id, serverSeq: ++seq }));

    return Response.json(
      answer({ logId, acknowledged, rejected, cursor: Math.max(request.cursor, seq) }),
    );
  };
}

const run = (store: ReturnType<typeof memoryStore>["store"], send: typeof fetch) =>
  runSync(store, { userId: actorId, signal: new AbortController().signal, send });

describe("sync adapter", () => {
  it("pushes, then pages pulls until the server has nothing more", async () => {
    const { store, applied } = memoryStore([event(1)]);

    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          answer({
            acknowledged: [{ id: event(1).id, serverSeq: 1 }],
            events: [{ event: event(1), serverSeq: 1 }],
            cursor: 500,
            hasMore: true,
            serverTime: 7,
          }),
        ),
      )
      .mockResolvedValueOnce(Response.json(answer({ cursor: 520, serverTime: 8 })));

    await expect(run(store, send)).resolves.toEqual({
      kind: "synced",
      pulled: 1,
      acknowledged: 1,
      rejected: [],
      waiting: [],
      serverTime: 8,
    });

    const bodies: Pushed[] = send.mock.calls.map(([, init]) =>
      JSON.parse(typeof init?.body === "string" ? init.body : "null"),
    );

    expect(bodies.map((body) => [body.expectedUserId, body.cursor, body.push.length])).toEqual([
      [actorId, 0, 1],
      [actorId, 500, 0],
    ]);
    expect(applied.map((round) => round.cursor)).toEqual([500, 520]);
  });

  it("keeps the device unchanged for 401, 409, network errors and unreadable responses", async () => {
    for (const [send, kind] of [
      [
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(Response.json({ error: "Sign in" }, { status: 401 })),
        "unauthorized",
      ],
      [
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(Response.json({ error: "Other account" }, { status: 409 })),
        "wrong-account",
      ],
      [vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch")), "offline"],
      [vi.fn<typeof fetch>().mockResolvedValue(Response.json({ acknowledged: "?" })), "outdated"],
      // A 200 whose body breaks off (a dropped connection) is retried, not "outdated".
      [
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(new Response('{"logId":"log-a","ackn', { status: 200 })),
        "failed",
      ],
      [
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            Response.json(
              { error: "Slow down" },
              { status: 429, headers: { "Retry-After": "30" } },
            ),
          ),
        "rate-limited",
      ],
      [
        vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: "Busy" }, { status: 503 })),
        "failed",
      ],
    ] as const) {
      const { store, applied, records } = memoryStore([event(1)]);
      expect((await run(store, send)).kind).toBe(kind);
      expect(applied).toEqual([]);
      expect(records.get(event(1).id)).toEqual({ event: event(1) });
    }
  });

  it("halves the batch on 413 down to one event, rejects that one and starts full again", async () => {
    const big = event(1);
    const memory = memoryStore([big, event(2), event(3), event(4), event(5)]);
    const accept = acknowledging();

    const { send, requests } = server((request) =>
      request.push.some((entry) => entry.id === big.id)
        ? Response.json({ error: "Request too large" }, { status: 413 })
        : accept(request),
    );

    const outcome = await run(memory.store, send);
    expect(requests.map((request) => request.push.length)).toEqual([5, 2, 1, 1, 1, 1, 1, 0]);
    expect(outcome).toMatchObject({
      kind: "synced",
      acknowledged: 4,
      rejected: [{ id: big.id, reason: "too-large" }],
    });
    expect(memory.records.get(big.id)).toEqual({ event: big, rejected: "too-large" });

    // The next sync starts with the full batch size again.
    for (const counter of [6, 7, 8]) memory.add(event(counter));
    requests.length = 0;
    await run(memory.store, send);
    expect(requests[0]!.push.map((entry) => entry.id)).toEqual(
      [6, 7, 8].map((counter) => event(counter).id),
    );
  });

  it("stores final rejections and keeps retryable ones pending without blocking newer events", async () => {
    const events = Array.from({ length: 202 }, (_, index) => event(index + 1));
    const [unknownType, otherAccount, invalid] = events;
    const memory = memoryStore(events);

    const { send, requests } = server(
      acknowledging("log-a", (entry) =>
        entry.id === unknownType!.id
          ? "unknown-type"
          : entry.id === otherAccount!.id
            ? "actor-mismatch"
            : entry.id === invalid!.id
              ? "invalid"
              : null,
      ),
    );

    const outcome = await run(memory.store, send);

    expect(requests.map((request) => request.push.length)).toEqual([200, 2]);
    expect(outcome).toMatchObject({
      kind: "synced",
      rejected: [{ id: invalid!.id, reason: "invalid" }],
      waiting: ["unknown-type"],
    });
    expect(memory.records.get(invalid!.id)?.rejected).toBe("invalid");
    expect(memory.records.get(unknownType!.id)).toEqual({ event: unknownType });
    expect(memory.records.get(otherAccount!.id)).toEqual({ event: otherAccount });

    // They are pushed again on the next sync.
    requests.length = 0;
    await run(memory.store, send);
    expect(requests[0]!.push.map((entry) => entry.id)).toEqual([unknownType!.id, otherAccount!.id]);
  });

  it("stores the first log ID and re-pushes everything when the server log changes", async () => {
    const first = memoryStore([event(1)]);
    await run(first.store, server(acknowledging("log-a")).send);
    expect(await first.store.logId()).toBe("log-a");

    // A device that synced everything with log A meets a reset server (log B).
    const memory = memoryStore([event(1), event(2)], {
      logId: "log-a",
      cursor: 40,
      serverSeq: true,
    });

    const { send, requests } = server(acknowledging("log-b"));
    const outcome = await run(memory.store, send);

    expect(requests.map((request) => [request.cursor, request.push.length])).toEqual([
      [40, 0],
      [0, 2],
    ]);
    expect(outcome).toMatchObject({ kind: "synced", acknowledged: 2 });
    expect(await memory.store.logId()).toBe("log-b");
    expect([...memory.records.values()].map((record) => record.serverSeq)).toEqual([1, 2]);
  });

  it("waits out a 429 for as long as the server asks", async () => {
    const { store } = memoryStore([event(1)]);

    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ error: "Slow down" }, { status: 429, headers: { "Retry-After": "30" } }),
      );

    await expect(run(store, send)).resolves.toEqual({ kind: "rate-limited", retryAfterMs: 30_000 });
  });

  it("keeps events the server holds back for the clock or its storage limit pending", async () => {
    const [ahead, full, fine] = [event(1), event(2), event(3)];
    const memory = memoryStore([ahead!, full!, fine!]);

    const { send } = server(
      acknowledging("log-a", (entry) =>
        entry.id === ahead!.id ? "clock-ahead" : entry.id === full!.id ? "quota" : null,
      ),
    );

    expect(await run(memory.store, send)).toMatchObject({
      kind: "synced",
      acknowledged: 1,
      rejected: [],
      waiting: ["clock-ahead", "quota"],
    });
    expect(memory.records.get(ahead!.id)).toEqual({ event: ahead });
    expect(memory.records.get(full!.id)).toEqual({ event: full });
  });

  it("starts over when the server lacks the event at its cursor (a restored file)", async () => {
    // The device synced two events; the server file was restored to before them.
    const memory = memoryStore([event(1), event(2)], {
      logId: "log-a",
      cursor: 2,
      serverSeq: true,
    });

    let restored = true;
    const accept = acknowledging("log-a");

    const { send, requests } = server((request) => {
      if (restored && request.cursor) {
        restored = false;

        return Response.json(answer({ cursor: 0, hasMore: true, resetCursor: true }));
      }

      return accept(request);
    });

    const outcome = await run(memory.store, send);

    expect(
      requests.map((request) => [request.cursor, request.cursorId ?? null, request.push.length]),
    ).toEqual([
      [2, event(2).id, 0],
      [0, null, 2],
    ]);
    expect(outcome).toMatchObject({ kind: "synced", acknowledged: 2 });
    expect([...memory.records.values()].map((record) => record.serverSeq)).toEqual([1, 2]);
  });

  it("propagates cancellation instead of reporting offline", async () => {
    const controller = new AbortController();
    controller.abort();
    const { store } = memoryStore([]);
    const send = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Aborted", "AbortError"));
    await expect(
      runSync(store, { userId: actorId, signal: controller.signal, send }),
    ).rejects.toThrow("Aborted");
  });
});
