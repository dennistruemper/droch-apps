import type { FinalRejection } from "../contracts/index.ts";

export type SyncStatus =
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
      /** The server did not know some event types; those events stay pending. */
      serverBehind: boolean;
      serverTime: number;
    }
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
  /** The last sync found events the server cannot read yet; they wait pending. */
  serverBehind: boolean;
  error: string;
};

export type Trigger = "start" | "append" | "online" | "visible" | "interval" | "manual" | "retry";

export type Message =
  | { kind: "trigger"; reason: Trigger }
  | { kind: "went-offline" }
  | { kind: "finished"; requestId: number; outcome: SyncOutcome; now: number };

export type Command =
  | { kind: "sync"; requestId: number }
  | { kind: "schedule-retry"; at: number }
  | { kind: "cancel-retry" }
  | { kind: "expire-session"; reason: "expired" | "wrong-account" }
  | { kind: "notify-tabs" }
  | { kind: "first-sync-complete" };

export type Transition = { model: Model; commands: Command[] };

export const maxBackoffMs = 60_000;

export function backoffDelay(attempt: number) {
  return Math.min(maxBackoffMs, 1000 * 2 ** Math.max(0, attempt - 1));
}

export function init(): Model {
  return {
    status: { kind: "idle" },
    nextRequestId: 1,
    again: false,
    failures: 0,
    lastSyncedAt: null,
    synced: false,
    clockSkewMs: null,
    serverBehind: false,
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
    case "trigger":
      switch (model.status.kind) {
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
            serverBehind: outcome.serverBehind,
            error: "",
          };

          const commands: Command[] = [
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
        case "failed": {
          const attempt = model.failures + 1;
          const retryAt = message.now + backoffDelay(attempt);

          return {
            model: {
              ...model,
              status: { kind: "backoff", attempt, retryAt },
              failures: attempt,
              again: false,
              error: outcome.message,
            },
            commands: [{ kind: "schedule-retry", at: retryAt }],
          };
        }
      }
    }
  }

  return unchanged;
}
