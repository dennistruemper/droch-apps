import type { FinalRejection } from "../contracts/index.ts";

/**
 * Why pushed events wait on the device: the server is older than this app
 * (`unknown-type`), they were written with a clock more than a day ahead
 * (`clock-ahead`), or the user's server log is full (`quota`).
 */
export type WaitReason = "unknown-type" | "clock-ahead" | "quota";

export type SyncStatus =
  /** The device log is still opening; triggers wait for `store-opened`. */
  | { kind: "opening" }
  | { kind: "idle" }
  | { kind: "syncing"; requestId: number }
  | { kind: "backoff"; attempt: number; retryAt: number }
  | { kind: "offline" }
  | { kind: "signed-out" }
  | { kind: "outdated-client" };

export type SyncOutcome =
  | {
      kind: "synced";
      pulled: number;
      acknowledged: number;
      /** Rejected for good in this sync; the records carry the flag from now on. */
      rejected: { id: string; reason: FinalRejection }[];
      /** Why some events stay pending, retried on the next sync. */
      waiting: WaitReason[];
      serverTime: number;
    }
  /** HTTP 429: retry no sooner than the server asked. */
  | { kind: "rate-limited"; retryAfterMs: number }
  | { kind: "offline" }
  | { kind: "unauthorized" }
  /** The browser's session belongs to another user than this device log. */
  | { kind: "wrong-account" }
  | { kind: "outdated" }
  | { kind: "failed"; message: string };

export type Model = {
  status: SyncStatus;
  nextRequestId: number;
  /** A trigger arrived while syncing; run once more afterwards. */
  again: boolean;
  /** Failed attempts since the last success, kept across an attempt in flight. */
  failures: number;
  lastSyncedAt: number | null;
  /** Set after the first successful round of this session (presets wait for it). */
  synced: boolean;
  clockSkewMs: number | null;
  /** Why the last sync left events pending on the device. */
  waiting: readonly WaitReason[];
  error: string;
};

export type Trigger = "start" | "append" | "online" | "visible" | "interval" | "manual" | "retry";

export type Message =
  /** The device log is open; the first sync starts. */
  | { kind: "store-opened" }
  | { kind: "trigger"; reason: Trigger }
  | { kind: "went-offline" }
  | { kind: "finished"; requestId: number; outcome: SyncOutcome; now: number };

export type Command =
  | { kind: "sync"; requestId: number }
  | { kind: "schedule-retry"; at: number }
  | { kind: "cancel-retry" }
  | { kind: "expire-session"; reason: "expired" | "wrong-account" }
  | { kind: "notify-tabs" }
  /** The server answered; an account that opened offline can check its session now. */
  | { kind: "server-reached" }
  | { kind: "first-sync-complete" };

export type Transition = { model: Model; commands: Command[] };

export const maxBackoffMs = 60_000;

export function backoffDelay(attempt: number) {
  return Math.min(maxBackoffMs, 1000 * 2 ** Math.max(0, attempt - 1));
}

export function init(): Model {
  return {
    status: { kind: "opening" },
    nextRequestId: 1,
    again: false,
    failures: 0,
    lastSyncedAt: null,
    synced: false,
    clockSkewMs: null,
    waiting: [],
    error: "",
  };
}

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };

  const start = (extra: Command[] = []): Transition => ({
    model: {
      ...model,
      status: { kind: "syncing", requestId: model.nextRequestId },
      nextRequestId: model.nextRequestId + 1,
      again: false,
    },
    commands: [...extra, { kind: "sync", requestId: model.nextRequestId }],
  });

  switch (message.kind) {
    case "store-opened":
      return model.status.kind === "opening" ? start() : unchanged;
    case "trigger":
      switch (model.status.kind) {
        // `online` or a visible page before the log is open: the opening sync covers it.
        case "opening":
          return unchanged;
        case "idle":
        case "offline":
          return start();
        case "syncing":
          return { model: { ...model, again: true }, commands: [] };
        case "backoff":
          // Periodic ticks wait for the retry timer; real signals retry immediately.
          return message.reason === "interval" || message.reason === "append"
            ? unchanged
            : start([{ kind: "cancel-retry" }]);
        case "signed-out":
        case "outdated-client":
          return unchanged;
      }

      break;
    case "went-offline":
      return model.status.kind === "idle" || model.status.kind === "backoff"
        ? {
            model: { ...model, status: { kind: "offline" } },
            commands: model.status.kind === "backoff" ? [{ kind: "cancel-retry" }] : [],
          }
        : unchanged;
    case "finished": {
      if (model.status.kind !== "syncing" || model.status.requestId !== message.requestId)
        return unchanged;

      const outcome = message.outcome;

      switch (outcome.kind) {
        case "synced": {
          const next: Model = {
            ...model,
            status: { kind: "idle" },
            failures: 0,
            lastSyncedAt: message.now,
            synced: true,
            clockSkewMs: outcome.serverTime - message.now,
            waiting: outcome.waiting,
            error: "",
          };

          const commands: Command[] = [
            { kind: "server-reached" },
            ...(outcome.pulled || outcome.acknowledged || outcome.rejected.length
              ? [{ kind: "notify-tabs" } as const]
              : []),
            ...(model.synced ? [] : [{ kind: "first-sync-complete" } as const]),
          ];

          if (!model.again) return { model: next, commands };
          const again = update(next, { kind: "trigger", reason: "retry" });

          return { model: again.model, commands: [...commands, ...again.commands] };
        }

        case "offline":
          return { model: { ...model, status: { kind: "offline" }, again: false }, commands: [] };
        case "unauthorized":
        case "wrong-account":
          // Pending events stay on the device untouched; signing in again as this
          // log's user resumes syncing.
          return {
            model: { ...model, status: { kind: "signed-out" }, again: false },
            commands: [
              {
                kind: "expire-session",
                reason: outcome.kind === "unauthorized" ? "expired" : "wrong-account",
              },
            ],
          };
        case "outdated":
          return {
            model: { ...model, status: { kind: "outdated-client" }, again: false },
            commands: [],
          };
        case "rate-limited":
        case "failed": {
          const attempt = model.failures + 1;

          const retryAt =
            message.now +
            Math.max(
              backoffDelay(attempt),
              outcome.kind === "rate-limited" ? outcome.retryAfterMs : 0,
            );

          return {
            model: {
              ...model,
              status: { kind: "backoff", attempt, retryAt },
              failures: attempt,
              again: false,
              error:
                outcome.kind === "rate-limited"
                  ? "The server asked Vigla to sync less often."
                  : outcome.message,
            },
            commands: [{ kind: "schedule-retry", at: retryAt }],
          };
        }
      }
    }
  }

  return unchanged;
}
