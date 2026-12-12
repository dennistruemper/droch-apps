import type { User } from "../contracts/auth/index.ts";

export type Instructions = { codeLength: 4 | 6; message: string };

export type Screen =
  | { kind: "loading" }
  | { kind: "email"; email: string }
  | { kind: "code"; email: string; instructions: Instructions }
  | { kind: "name"; email: string; code: string }
  /** `offline` marks a last-known user opened while the session could not be checked. */
  | { kind: "signed-in"; user: User; offline: boolean };

export type Command = { id: number } & (
  | { kind: "load-session" }
  | { kind: "send-code"; email: string }
  | { kind: "verify"; email: string; code: string; name?: string }
  | { kind: "sign-out" }
);

export type Model = {
  screen: Screen;
  pending: Command | null;
  nextId: number;
  error: string;
  /** Last user known on this device; only offline-capable apps provide one. */
  cachedUser: User | null;
};

export type Message =
  | { kind: "submit"; email: string; code: string; name: string }
  | { kind: "resend" }
  | { kind: "change-email" }
  | { kind: "sign-out" }
  /** `error` replaces the default expired-session text, e.g. for another account. */
  | { kind: "session-expired"; error?: string }
  | { kind: "retry-session" }
  | { kind: "session-loaded"; id: number; user: User | null }
  | { kind: "unreachable"; id: number; error: string }
  | { kind: "code-sent"; id: number; instructions: Instructions }
  | { kind: "verified"; id: number; user: User }
  | { kind: "name-needed"; id: number }
  | { kind: "signed-out"; id: number }
  | { kind: "failed"; id: number; error: string };

export type Transition = { model: Model; commands: Command[] };

export const expiredMessage =
  "Your session has ended. Sign in again; changes saved on this device are kept.";

export function init(cachedUser: User | null = null): Transition {
  const command: Command = { kind: "load-session", id: 1 };

  return {
    model: { screen: { kind: "loading" }, pending: command, nextId: 2, error: "", cachedUser },
    commands: [command],
  };
}

/** Pure transitions describe effects; the component's runner executes them. */
export function update(model: Model, message: Message): Transition {
  const unchanged = { model, commands: [] };

  const start = (command: Command, screen = model.screen): Transition => ({
    model: { ...model, screen, pending: command, nextId: model.nextId + 1, error: "" },
    commands: [command],
  });

  const finish = (screen: Screen, error = ""): Transition => ({
    model: {
      ...model,
      screen,
      pending: null,
      error,
      cachedUser:
        screen.kind === "signed-in"
          ? screen.user
          : screen.kind === "email"
            ? null
            : model.cachedUser,
    },
    commands: [],
  });

  switch (message.kind) {
    case "submit": {
      if (model.pending) return unchanged;

      if (model.screen.kind === "email") {
        const email = message.email.trim();

        return start({ kind: "send-code", id: model.nextId, email }, { kind: "email", email });
      }

      if (model.screen.kind === "code")
        return start({
          kind: "verify",
          id: model.nextId,
          email: model.screen.email,
          code: message.code,
        });

      if (model.screen.kind === "name")
        return start({
          kind: "verify",
          id: model.nextId,
          email: model.screen.email,
          code: model.screen.code,
          name: message.name.trim(),
        });

      return unchanged;
    }

    case "change-email":
      return !model.pending && (model.screen.kind === "code" || model.screen.kind === "name")
        ? finish({ kind: "email", email: model.screen.email })
        : unchanged;
    case "resend":
      return !model.pending && model.screen.kind === "code"
        ? start({ kind: "send-code", id: model.nextId, email: model.screen.email })
        : unchanged;
    case "sign-out":
      return !model.pending && model.screen.kind === "signed-in"
        ? start({ kind: "sign-out", id: model.nextId })
        : unchanged;
    case "session-expired":
      // The server rejected the session; drop the cached user without another request.
      return model.screen.kind === "signed-in"
        ? {
            model: {
              ...model,
              screen: { kind: "email", email: "" },
              pending: null,
              error: message.error ?? expiredMessage,
              cachedUser: null,
            },
            commands: [],
          }
        : unchanged;
    case "retry-session":
      return !model.pending && model.screen.kind === "signed-in" && model.screen.offline
        ? start({ kind: "load-session", id: model.nextId })
        : unchanged;
    case "session-loaded":
    case "unreachable":
    case "code-sent":
    case "verified":
    case "name-needed":
    case "signed-out":
    case "failed":
      if (!model.pending || message.id !== model.pending.id) return unchanged;

      switch (message.kind) {
        case "session-loaded":
          return model.pending.kind === "load-session"
            ? finish(
                message.user
                  ? { kind: "signed-in", user: message.user, offline: false }
                  : { kind: "email", email: "" },
              )
            : unchanged;
        case "unreachable":
          // Offline start: open with the last known user instead of the sign-in form.
          if (model.pending.kind === "load-session" && model.screen.kind === "signed-in")
            return finish(model.screen);

          if (model.pending.kind === "load-session" && model.cachedUser)
            return finish({ kind: "signed-in", user: model.cachedUser, offline: true });

          return finish(
            model.screen.kind === "loading" ? { kind: "email", email: "" } : model.screen,
            message.error,
          );
        case "code-sent":
          return model.pending.kind === "send-code"
            ? finish({
                kind: "code",
                email: model.pending.email,
                instructions: message.instructions,
              })
            : unchanged;
        case "name-needed":
          return model.pending.kind === "verify"
            ? finish({ kind: "name", email: model.pending.email, code: model.pending.code })
            : unchanged;
        case "verified":
          return model.pending.kind === "verify"
            ? finish({ kind: "signed-in", user: message.user, offline: false })
            : unchanged;
        case "signed-out":
          return model.pending.kind === "sign-out"
            ? finish({ kind: "email", email: "" })
            : unchanged;
        case "failed":
          return finish(
            model.screen.kind === "loading" ? { kind: "email", email: "" } : model.screen,
            message.error,
          );
      }
  }
}
