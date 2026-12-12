/**
 * "Sign out and remove this device's data": ask, check what would be lost, sign out,
 * then remove. Nothing is removed unless the server signed the device out.
 */
export type Model =
  | { kind: "idle" }
  | { kind: "confirming" }
  | { kind: "removing" }
  | { kind: "failed"; error: string };

/** What the device knows when the user confirms, read at dispatch time. */
export type Facts = {
  /** Changes the server has not stored yet. */
  pending: number;
  /** The session was checked with the server, and the browser is online. */
  connected: boolean;
};

export type Message =
  | { kind: "ask" }
  | { kind: "cancel" }
  | { kind: "confirm"; facts: Facts }
  | { kind: "sign-out-failed" };

export type Command = { kind: "sign-out-and-remove" };

export type Transition = { model: Model; commands: Command[] };

export const init = (): Model => ({ kind: "idle" });

/** Why removing now would lose data or could not sign out; null when it is safe. */
export function blocker(facts: Facts): string | null {
  if (facts.pending > 0)
    return `${facts.pending === 1 ? "1 change has" : `${facts.pending} changes have`} not reached the server yet. Sync first, or sign out without removing them.`;

  if (!facts.connected)
    return "Removing needs a connection, so the server can sign this device out first.";

  return null;
}

export function update(model: Model, message: Message): Transition {
  const unchanged = { model, commands: [] };

  switch (message.kind) {
    case "ask":
      return model.kind === "idle" || model.kind === "failed"
        ? { model: { kind: "confirming" }, commands: [] }
        : unchanged;
    case "cancel":
      return model.kind === "confirming" || model.kind === "failed"
        ? { model: init(), commands: [] }
        : unchanged;
    case "confirm": {
      if (model.kind !== "confirming") return unchanged;
      const error = blocker(message.facts);

      return error
        ? { model: { kind: "failed", error }, commands: [] }
        : { model: { kind: "removing" }, commands: [{ kind: "sign-out-and-remove" }] };
    }

    case "sign-out-failed":
      return model.kind === "removing"
        ? {
            model: {
              kind: "failed",
              error: "Vigla could not sign out, so nothing was removed. Try again.",
            },
            commands: [],
          }
        : unchanged;
  }
}
