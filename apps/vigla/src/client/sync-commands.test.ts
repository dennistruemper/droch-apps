import { describe, expect, it, vi } from "vitest";
import { formatHlc, type Envelope } from "../domain/index.ts";
import type { StoredEvent } from "../contracts/index.ts";
import { runSync } from "./sync-commands.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

const event = (counter: number): Envelope => ({
  id: formatHlc(1_800_000_000_000, counter, "phone001"),
  type: "goal.voided",
  version: 1,
  actorId,
  occurredAt: "2026-12-06T10:00:00+01:00",
  payload: { goalId: `g${counter}` },
});

function memoryStore(pending: Envelope[]) {
  const applied: { acknowledged: number; pulled: readonly StoredEvent[]; cursor: number }[] = [];
  let cursor = 0;

  return {
    applied,
    store: {
      cursor: async () => cursor,
      pending: async (limit: number) => pending.slice(0, limit),
      applySync: async (
        acknowledged: readonly { id: string; serverSeq: number }[],
        _rejected: readonly unknown[],
        pulled: readonly StoredEvent[],
        next: number,
      ) => {
        pending = pending.filter((entry) => !acknowledged.some((ack) => ack.id === entry.id));
        applied.push({ acknowledged: acknowledged.length, pulled, cursor: next });
        cursor = next;

        return { added: pulled.length };
      },
    },
  };
}

const response = (body: unknown, status = 200) => Response.json(body, { status });

describe("sync adapter", () => {
  it("pushes, then pages pulls until the server has nothing more", async () => {
    const { store, applied } = memoryStore([event(1)]);

    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response({
          acknowledged: [{ id: event(1).id, serverSeq: 1 }],
          rejected: [],
          events: [{ event: event(1), serverSeq: 1 }],
          cursor: 500,
          hasMore: true,
          serverTime: 7,
        }),
      )
      .mockResolvedValueOnce(
        response({
          acknowledged: [],
          rejected: [],
          events: [],
          cursor: 520,
          hasMore: false,
          serverTime: 8,
        }),
      );

    await expect(runSync(store, new AbortController().signal, send)).resolves.toEqual({
      kind: "synced",
      pulled: 1,
      acknowledged: 1,
      rejected: [],
      serverTime: 8,
    });

    const bodies = send.mock.calls.map(([, init]) =>
      JSON.parse(typeof init?.body === "string" ? init.body : "null"),
    );

    expect(bodies.map((body) => [body.cursor, body.push.length])).toEqual([
      [0, 1],
      [500, 0],
    ]);
    expect(applied.map((round) => round.cursor)).toEqual([500, 520]);
  });

  it("keeps the device unchanged for 401, network errors and unreadable responses", async () => {
    for (const [send, kind] of [
      [
        vi.fn<typeof fetch>().mockResolvedValue(response({ error: "Sign in" }, 401)),
        "unauthorized",
      ],
      [vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch")), "offline"],
      [vi.fn<typeof fetch>().mockResolvedValue(response({ acknowledged: "?" })), "outdated"],
      [vi.fn<typeof fetch>().mockResolvedValue(response({ error: "Busy" }, 503)), "failed"],
    ] as const) {
      const { store, applied } = memoryStore([event(1)]);
      expect((await runSync(store, new AbortController().signal, send)).kind).toBe(kind);
      expect(applied).toEqual([]);
    }
  });

  it("propagates cancellation instead of reporting offline", async () => {
    const controller = new AbortController();
    controller.abort();
    const { store } = memoryStore([]);
    const send = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Aborted", "AbortError"));
    await expect(runSync(store, controller.signal, send)).rejects.toThrow("Aborted");
  });
});
