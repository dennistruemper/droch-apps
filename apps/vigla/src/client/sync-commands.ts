import * as v from "valibot";
import { isFinalRejection, syncLimits, syncResponseSchema } from "../contracts/index.ts";
import type { EventStore } from "./event-store.ts";
import type { SyncOutcome, WaitReason } from "./sync-model.ts";

type SyncStore = Pick<EventStore, "pending" | "position" | "applySync" | "logId" | "adoptLog">;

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
 * - A new server log ID means the server file was reset, and `resetCursor` that it
 *   was restored from an older copy: acknowledgements and the cursor are forgotten
 *   and everything is pushed and pulled again.
 * - 429 asks to slow down; a body that cannot be read after a 200 (a dropped
 *   connection) is retried. Only a body that parses but fails the schema means
 *   this build is outdated.
 */
export async function runSync(
  store: SyncStore,
  options: { userId: string; signal: AbortSignal; send?: typeof fetch; now?: () => number },
): Promise<SyncOutcome> {
  const { userId, signal, send = fetch, now = Date.now } = options;
  let { cursor, cursorId } = await store.position();
  let logId = await store.logId();
  let batch: number = syncLimits.pushEvents;
  const heldBack = new Set<string>();
  let pulled = 0;
  let acknowledged = 0;
  const rejected: Rejection[] = [];
  const waiting = new Set<WaitReason>();
  let serverTime = 0;

  /** Forget acknowledgements and the cursor; push and pull everything again. */
  const startOver = async (nextLogId: string) => {
    await store.adoptLog(nextLogId, true);
    logId = nextLogId;
    cursor = 0;
    cursorId = null;
    heldBack.clear();
  };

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
          ...(cursor && cursorId ? { cursorId } : {}),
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
      await store.applySync({
        acknowledged: [],
        rejected: [rejection],
        pulled: [],
        cursor,
        now: now(),
      });
      rejected.push(rejection);
      continue;
    }

    if (response.status === 429)
      return { kind: "rate-limited", retryAfterMs: retryAfter(response.headers) };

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

    let json: unknown;

    try {
      json = await response.json();
    } catch (error) {
      if (signal.aborted) throw error;

      // The connection dropped while the body arrived; nothing was stored here.
      return { kind: "failed", message: "The connection dropped during sync." };
    }

    const parsed = v.safeParse(syncResponseSchema, json);

    // A response this build cannot read means the server speaks a newer protocol.
    if (!parsed.success) return { kind: "outdated" };
    const body = parsed.output;

    // The first sync only remembers the server's log.
    if (logId === null) {
      await store.adoptLog(body.logId, false);
      logId = body.logId;
    }

    if (body.resetCursor || logId !== body.logId) {
      // Discard this answer: it was computed against the forgotten cursor.
      await startOver(body.logId);
      continue;
    }

    const final: { id: string; reason: "invalid" | "too-large" | "id-conflict" }[] = [];

    for (const rejection of body.rejected)
      if (isFinalRejection(rejection.reason))
        final.push({ ...rejection, reason: rejection.reason });
      else {
        heldBack.add(rejection.id);

        if (rejection.reason !== "actor-mismatch") waiting.add(rejection.reason);
      }

    const caughtUp = !body.hasMore && push.length < batch;

    const stored = await store.applySync({
      acknowledged: body.acknowledged,
      rejected: final,
      pulled: [...(body.conflicts ?? []), ...body.events],
      cursor: body.cursor,
      recover: caughtUp,
      now: now(),
    });

    pulled += stored.added;
    acknowledged += body.acknowledged.length;
    rejected.push(...final);
    serverTime = body.serverTime;
    cursor = body.cursor;
    cursorId = body.events.at(-1)?.event.id ?? cursorId;

    if (caughtUp && !stored.retried) break;
  }

  return {
    kind: "synced",
    pulled,
    acknowledged,
    rejected,
    waiting: [...waiting].sort(),
    serverTime,
  };
}

/** Retry-After in seconds, else a minute. */
function retryAfter(headers: Headers) {
  const seconds = Number(headers.get("Retry-After"));

  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000;
}

/** Only one tab syncs a user's log at a time. */
export function withSyncLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && "locks" in navigator)
    return navigator.locks.request(`vigla-sync-${userId}`, work);

  return work();
}
