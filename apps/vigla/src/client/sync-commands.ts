import { syncLimits, syncResponseSchema } from "../contracts/index.ts";
import type { EventStore } from "./event-store.ts";
import type { SyncOutcome } from "./sync-model.ts";

type SyncStore = Pick<EventStore, "pending" | "cursor" | "applySync">;

export const buildId: string =
  typeof import.meta.env.VITE_BUILD_ID === "string" ? import.meta.env.VITE_BUILD_ID : "development";

/**
 * One sync round: push pending events, then pull until the server has nothing more.
 * Responses are validated before anything is written to the device.
 */
export async function runSync(
  store: SyncStore,
  signal: AbortSignal,
  send: typeof fetch = fetch,
): Promise<SyncOutcome> {
  let cursor = await store.cursor();
  let pulled = 0;
  let acknowledged = 0;
  const rejected: Extract<SyncOutcome, { kind: "synced" }>["rejected"] = [];
  let serverTime = 0;

  for (let round = 0; round < 1000; round++) {
    const push = await store.pending(syncLimits.pushEvents);
    let response: Response;

    try {
      response = await send("/api/vigla/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cursor, push, build: buildId }),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error;

      return { kind: "offline" };
    }

    if (response.status === 401) return { kind: "unauthorized" };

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

    const stored = await store.applySync(
      body.acknowledged,
      body.rejected,
      body.events,
      body.cursor,
    );

    pulled += stored.added;
    acknowledged += body.acknowledged.length;
    rejected.push(...body.rejected);
    serverTime = body.serverTime;
    cursor = body.cursor;

    if (!body.hasMore && push.length < syncLimits.pushEvents) break;
  }

  return { kind: "synced", pulled, acknowledged, rejected, serverTime };
}

/** Only one tab syncs a user's log at a time. */
export function withSyncLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && "locks" in navigator)
    return navigator.locks.request(`vigla-sync-${userId}`, work);

  return work();
}
