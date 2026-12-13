import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import {
  formatHlc,
  InvalidEventError,
  limits,
  maxClockAheadMs,
  type Envelope,
  type EventDraft,
} from "../domain/index.ts";
import {
  assertStorableSize,
  isFinallyRejected,
  isPending,
  openEventStore,
  type EventStore,
  type SyncRound,
} from "./event-store.ts";

const event = (payload: unknown): Envelope => ({
  id: formatHlc(1_800_000_000_000, 0, "phone001"),
  type: "track.defined",
  version: 1,
  actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
  occurredAt: "2026-12-06T10:00:00+01:00",
  payload,
});

describe("device records", () => {
  it("keeps retryable rejections pending and visible, final ones out", () => {
    const record = { event: event({}), tags: [] };
    expect(isPending(record)).toBe(true);
    expect(isPending({ ...record, serverSeq: 3 })).toBe(false);

    for (const reason of ["unknown-type", "actor-mismatch"] as const) {
      expect(isPending({ ...record, rejected: reason })).toBe(true);
      expect(isFinallyRejected({ ...record, rejected: reason })).toBe(false);
    }

    for (const reason of ["invalid", "too-large", "id-conflict"] as const) {
      expect(isPending({ ...record, rejected: reason })).toBe(false);
      expect(isFinallyRejected({ ...record, rejected: reason })).toBe(true);
    }
  });

  it("refuses events over the server's per-event limit in UTF-8 bytes", () => {
    // Within the schema's character limits but over 8 KiB as JSON in UTF-8 ("\u0001" escapes).
    const protocol = "\u0001".repeat(limits.note);

    const rubric = Array.from({ length: limits.rubricCriteria }, () =>
      "\u0001".repeat(limits.criterion),
    );

    expect(() => assertStorableSize([event({ protocol })])).not.toThrow();
    expect(() => assertStorableSize([event({ protocol, rubric })])).toThrow(InvalidEventError);
  });
});

const userId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";
const now = 1_800_000_000_000;
const at = "2026-12-06T10:00:00+01:00";
const voided = (goalId: string): EventDraft => ({ type: "goal.voided", payload: { goalId } });

/** An event another device wrote. */
const remote = (counter: number, payload: unknown = { goalId: `r${counter}` }, wall = now) => ({
  id: formatHlc(wall, counter, "laptop01"),
  type: "goal.voided",
  version: 1,
  actorId: userId,
  occurredAt: at,
  payload,
});

const round = (patch: Partial<SyncRound>): SyncRound => ({
  acknowledged: [],
  rejected: [],
  pulled: [],
  cursor: 0,
  now,
  ...patch,
});

describe("IndexedDB event store", () => {
  let store: EventStore;

  beforeEach(async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    store = await openEventStore(userId);
  });

  afterEach(() => {
    store.close();
    vi.unstubAllGlobals();
  });

  const hlcAfterAppend = async () => {
    const [event] = await store.append(userId, [voided("probe")], 0, at);

    return event!.id;
  };

  it("writes the HLC state with the events and aborts the whole append on an invalid one", async () => {
    const [first, second] = await store.append(userId, [voided("a"), voided("b")], now, at);
    expect([first!.id, second!.id]).toEqual([
      formatHlc(now, 0, await store.deviceId()),
      formatHlc(now, 1, await store.deviceId()),
    ]);

    // A refused draft writes nothing, neither events nor clock.
    await expect(
      store.append(
        userId,
        [voided("c"), { type: "goal.voided", payload: { goalId: "" } }],
        now,
        at,
      ),
    ).rejects.toThrow(InvalidEventError);

    const huge: EventDraft = {
      type: "track.defined",
      payload: {
        trackId: "t",
        metricId: "m",
        variant: "v",
        kind: "score",
        unit: "pts",
        direction: "higher",
        protocol: "\u0001".repeat(limits.note),
        rubric: Array.from({ length: limits.rubricCriteria }, () =>
          "\u0001".repeat(limits.criterion),
        ),
      },
    };

    await expect(store.append(userId, [voided("d"), huge], now, at)).rejects.toThrow(
      InvalidEventError,
    );

    expect((await store.all()).map((record) => record.event.id)).toEqual([first!.id, second!.id]);
    // The clock continues after the last stored event: the failed appends left it alone.
    expect(await hlcAfterAppend()).toBe(formatHlc(now, 2, await store.deviceId()));
  });

  it("stores acknowledgements, pulled events, the cursor and the merged clock in one round", async () => {
    const [own] = await store.append(userId, [voided("own")], now, at);
    const pulled = remote(7, undefined, now + 5000);

    const result = await store.applySync(
      round({
        acknowledged: [{ id: own!.id, serverSeq: 1 }],
        pulled: [
          { event: own!, serverSeq: 1 },
          { event: pulled, serverSeq: 2 },
        ],
        cursor: 2,
      }),
    );

    expect(result).toEqual({ added: 1, retried: 0 });
    expect(await store.pending(10)).toEqual([]);
    expect(await store.position()).toEqual({ cursor: 2, cursorId: pulled.id });
    // The next local event sorts after the pulled one although the local clock is behind.
    expect(await hlcAfterAppend()).toBe(formatHlc(now + 5000, 8, await store.deviceId()));
  });

  it("ignores a pulled HLC more than a day ahead when merging the clock", async () => {
    const ahead = remote(0, undefined, now + maxClockAheadMs + 1);
    await store.applySync(round({ pulled: [{ event: ahead, serverSeq: 1 }], cursor: 1 }));

    expect((await store.all()).map((record) => record.event)).toEqual([ahead]);
    // The clock stays where it was (never ticked), not a day and more ahead.
    expect(await hlcAfterAppend()).toBe(formatHlc(0, 1, await store.deviceId()));
  });

  it("archives a different local event under a pulled ID and installs the accepted one", async () => {
    const [local] = await store.append(userId, [voided("local")], now, at);
    const accepted = { ...local!, payload: { goalId: "accepted" } };

    await store.applySync(
      round({
        rejected: [{ id: local!.id, reason: "id-conflict" }],
        pulled: [{ event: accepted, serverSeq: 1 }],
        cursor: 1,
      }),
    );

    const records = await store.all();
    expect(records.find((record) => record.serverSeq === 1)?.event).toEqual(accepted);
    // The original stays readable in the conflict archive, refused for good.
    expect(records.find((record) => record.rejected === "id-conflict")?.event).toEqual(local);
    expect(await store.pending(10)).toEqual([]);

    // Pulling the same accepted event again changes nothing.
    await store.applySync(round({ pulled: [{ event: accepted, serverSeq: 1 }], cursor: 1 }));
    expect(await store.all()).toHaveLength(2);
  });

  it("clears a stale acknowledgement instead of aborting when a sequence number is reused", async () => {
    const [first, second] = await store.append(userId, [voided("a"), voided("b")], now, at);

    await store.applySync(
      round({
        acknowledged: [
          { id: first!.id, serverSeq: 3 },
          { id: second!.id, serverSeq: 4 },
        ],
        cursor: 4,
      }),
    );

    // A server copy that numbers events differently hands out sequence 4 again.
    const other = remote(1);
    await store.applySync(round({ pulled: [{ event: other, serverSeq: 4 }], cursor: 4 }));
    expect((await store.pending(10)).map((event) => event.id)).toEqual([second!.id]);

    // And an acknowledgement can move a record onto a number another one held.
    await store.applySync(round({ acknowledged: [{ id: second!.id, serverSeq: 3 }], cursor: 4 }));
    expect((await store.pending(10)).map((event) => event.id)).toEqual([first!.id]);
    const seqs = (await store.all()).map((record) => record.serverSeq);
    expect(seqs.filter((seq) => seq !== undefined).sort((a, b) => a - b)).toEqual([3, 4]);
  });

  it("forgets acknowledgements and the cursor only when a known log is replaced", async () => {
    const [own] = await store.append(userId, [voided("own")], now, at);
    await store.adoptLog("log-a", false);

    await store.applySync(
      round({
        acknowledged: [{ id: own!.id, serverSeq: 1 }],
        pulled: [{ event: own!, serverSeq: 1 }],
        cursor: 1,
      }),
    );

    await store.adoptLog("log-a", false);
    expect(await store.position()).toEqual({ cursor: 1, cursorId: own!.id });
    const before = await store.changesSince(null);

    await store.adoptLog("log-b", true);
    expect(await store.logId()).toBe("log-b");
    expect(await store.position()).toEqual({ cursor: 0, cursorId: null });
    expect((await store.pending(10)).map((event) => event.id)).toEqual([own!.id]);
    expect((await store.changesSince(before!.revision))?.revision).toBe(before!.revision + 1);
  });

  it("replays a conflicted set under a recovery ID once caught up", async () => {
    const [session] = await store
      .append(
        userId,
        [
          {
            type: "exercise.defined",
            payload: { exerciseId: "e", name: "Rows", equipment: [], unit: "reps" },
          },
          { type: "training.session-started", payload: { sessionId: "s" } },
        ],
        now,
        at,
      )
      .then((events) => events.slice(1));

    const [local] = await store.append(
      userId,
      [
        {
          type: "training.set-logged",
          payload: { setId: "mine", sessionId: "s", exerciseId: "e", reps: 8 },
        },
      ],
      now + 10,
      at,
    );

    const confirmed = await store.all();

    await store.applySync(
      round({
        acknowledged: confirmed.map((record, index) => ({
          id: record.event.id,
          serverSeq: index + 1,
        })),
        cursor: 2,
      }),
    );

    // Another device wrote a different set under the same ID.
    const theirs = {
      ...local!,
      payload: { setId: "theirs", sessionId: "s", exerciseId: "e", reps: 5 },
    };

    const result = await store.applySync(
      round({
        rejected: [{ id: local!.id, reason: "id-conflict" }],
        pulled: [{ event: theirs, serverSeq: 3 }],
        cursor: 3,
        recover: true,
      }),
    );

    expect(session).toBeDefined();
    expect(result.retried).toBe(1);
    const [retry] = await store.pending(10);
    expect(retry?.payload).toEqual(local!.payload);
    expect(retry?.id.split(":").slice(0, 2)).toEqual(local!.id.split(":").slice(0, 2));
    expect(retry?.id.split(":")[2]).toMatch(/^recovered/);

    // A second caught-up round does not retry it again.
    expect((await store.applySync(round({ cursor: 3, recover: true }))).retried).toBe(0);
  });
});
