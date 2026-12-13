import { InvalidEventError, type EventDraft } from "../domain/index.ts";

/**
 * One form's saves: at most one append in flight, so a double tap cannot write an
 * event twice. `Action` names what is being saved (e.g. "retire" or "void").
 */
export type Model<Action> = {
  pending: { requestId: number; action: Action } | null;
  nextRequestId: number;
  /** Why the input cannot be saved yet, shown inline next to the form. */
  error: string;
};

export type Checked = { ok: true; value: EventDraft[] } | { ok: false; error: string };

export type Message<Action> =
  /** The view validated the input at dispatch time; invalid input is never appended. */
  | { kind: "submit"; action: Action; checked: Checked }
  | { kind: "saved"; requestId: number }
  | { kind: "failed"; requestId: number; error: string };

export type Command<Action> =
  | { kind: "append"; requestId: number; drafts: EventDraft[] }
  | { kind: "done"; action: Action }
  | { kind: "report"; error: string };

export type Transition<Action> = { model: Model<Action>; commands: Command<Action>[] };

export function init<Action>(): Model<Action> {
  return { pending: null, nextRequestId: 1, error: "" };
}

export function update<Action>(model: Model<Action>, message: Message<Action>): Transition<Action> {
  const unchanged: Transition<Action> = { model, commands: [] };

  switch (message.kind) {
    case "submit": {
      if (model.pending) return unchanged;

      if (!message.checked.ok)
        return { model: { ...model, error: message.checked.error }, commands: [] };

      // Nothing changed: finish without writing an event.
      if (!message.checked.value.length)
        return {
          model: { ...model, error: "" },
          commands: [{ kind: "done", action: message.action }],
        };

      return {
        model: {
          pending: { requestId: model.nextRequestId, action: message.action },
          nextRequestId: model.nextRequestId + 1,
          error: "",
        },
        commands: [
          { kind: "append", requestId: model.nextRequestId, drafts: message.checked.value },
        ],
      };
    }

    case "saved":
    case "failed": {
      const pending = model.pending;

      if (!pending || pending.requestId !== message.requestId) return unchanged;
      const next = { ...model, pending: null };

      return message.kind === "saved"
        ? { model: next, commands: [{ kind: "done", action: pending.action }] }
        : { model: next, commands: [{ kind: "report", error: message.error }] };
    }
  }
}

/** The text shown when appending to the device log failed. */
export function appendErrorText(error: unknown) {
  return error instanceof InvalidEventError
    ? "Could not save: Vigla built an invalid entry. Nothing was stored; please report this bug."
    : "Could not save on this device. Try again.";
}
