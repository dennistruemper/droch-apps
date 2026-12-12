import { isFinalRejection, syncLimits, syncResponseSchema } from "../contracts/index.ts";
import type { EventStore } from "./event-store.ts";
import type { SyncOutcome } from "./sync-model.ts";

type SyncStore = Pick<EventStore, "pending" | "cursor" | "applySync" | "logId" | "adoptLog">;

type Rejection = Extract<SyncOutcome, { kind: "synced" }>["rejected"][number];

export const buildId: string =
  typeof import.meta.env.VITE_BUILD_ID === "string" ? import.meta.env.VITE_BUILD_ID : "development";

/**
 * One sync round: push pending events, then pull until the server has nothing more.
 * Responses are validated before anything is written to the device.
 *
 * - 401 and 409 (the cookie belongs to another user) change nothing on the device.
 * - 413 halves the push batch down to one event; one event still too large alone is
 *   rejected as `too-large`. The next sync starts with the full batch again.
 * - Final rejections are stored; retryable ones stay pending and are held back for
 *   the rest of this sync so newer events still get through.
 * - A new server log ID means the server file was reset: acknowledgements and the
 *   cursor are forgotten and everything is pushed and pulled again.
 */
export async function runSync(
  store: SyncStore,
  options: { userId: string; signal: AbortSignal; send?: typeof fetch },
): Promise<SyncOutcome> {
  const { userId, signal, send = fetch } = options;
  let cursor = await store.cursor();
  let logId = await store.logId();
  let batch: number = syncLimits.pushEvents;
  const heldBack = new Set<string>();
  let pulled = 0;
  let acknowledged = 0;
  const rejected: Rejection[] = [];
  let serverBehind = false;
  let serverTime = 0;

  for (let round = 0; round < 1000; round++) {
    const push = await store.pending(batch, heldBack);
    let response: Response;

    try {
      response = await send("/api/vigla/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedUserId: userId,
          cursor,
          push,
          build: buildId,
          recoverConflicts: true,
        }),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error;

      return { kind: "offline" };
    }

    if (response.status === 401) return { kind: "unauthorized" };

    if (response.status === 409) return { kind: "wrong-account" };

    if (response.status === 413 && push.length > 1) {
      batch = Math.max(1, Math.floor(push.length / 2));
      continue;
    }

    if (response.status === 413 && push.length === 1) {
      const rejection = { id: push[0]!.id, reason: "too-large" } as const;
      await store.applySync([], [rejection], [], cursor);
      rejected.push(rejection);
      continue;
    }

    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);

      return {
        kind: "failed",
        message:
          body && typeof body === "object" && "error" in body && typeof body.error === "string"
            ? body.error
            : `Sync failed (HTTP ${response.status}).`,
      };
    }

    const parsed = syncResponseSchema.safeParse(await response.json().catch(() => null));

    // A response this build cannot read means the server speaks a newer protocol.
    if (!parsed.success) return { kind: "outdated" };
    const body = parsed.data;

    if (logId !== body.logId) {
      const reset = logId !== null;
      await store.adoptLog(body.logId, reset);
      logId = body.logId;

      if (reset) {
        // Discard this answer: it was computed against the forgotten cursor.
        cursor = 0;
        heldBack.clear();
        continue;
      }
    }

    const final: { id: string; reason: "invalid" | "too-large" | "id-conflict" }[] = [];

    for (const rejection of body.rejected)
      if (isFinalRejection(rejection.reason))
        final.push({ ...rejection, reason: rejection.reason });
      else {
        heldBack.add(rejection.id);

        if (rejection.reason === "unknown-type") serverBehind = true;
      }

    const caughtUp = !body.hasMore && push.length < batch;

    const stored = await store.applySync(
      body.acknowledged,
      final,
      [...(body.conflicts ?? []), ...body.events],
      body.cursor,
      caughtUp,
    );

    pulled += stored.added;
    acknowledged += body.acknowledged.length;
    rejected.push(...final);
    serverTime = body.serverTime;
    cursor = body.cursor;

    if (caughtUp && !stored.retried) break;
  }

  return { kind: "synced", pulled, acknowledged, rejected, serverBehind, serverTime };
}

/** Only one tab syncs a user's log at a time. */
export function withSyncLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && "locks" in navigator)
    return navigator.locks.request(`vigla-sync-${userId}`, work);

  return work();
}
