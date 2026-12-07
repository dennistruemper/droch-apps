import { createSignal, onSettled } from "solid-js";
import type { EventDraft } from "../domain/index.ts";
import {
  appendErrorText,
  init,
  update,
  type Checked,
  type Command,
  type Message,
} from "./save-model.ts";

/**
 * Adapter for `save-model.ts` inside a component: appends through Vigla, reports
 * failures as a toast and calls `onDone` once an action is stored. Completions
 * after the component is gone only report failures.
 */
export function createSaveAction<Action>(effects: {
  append: (drafts: readonly EventDraft[]) => Promise<void>;
  toast: (message: string) => void;
  onDone: (action: Action) => void;
}) {
  let current = init<Action>();
  const [model, setModel] = createSignal(current);
  let disposed = false;

  onSettled(() => () => {
    disposed = true;
  });

  function dispatch(message: Message<Action>) {
    if (disposed) return;
    // Transition ordering stays synchronous; Solid renders the signal later.
    const transition = update(current, message);
    current = transition.model;
    setModel(current);

    for (const command of transition.commands) execute(command);
  }

  function execute(command: Command<Action>) {
    switch (command.kind) {
      case "append":
        effects
          .append(command.drafts)
          .then(() => dispatch({ kind: "saved", requestId: command.requestId }))
          .catch((error: unknown) => {
            const text = appendErrorText(error);

            if (disposed) effects.toast(text);
            else dispatch({ kind: "failed", requestId: command.requestId, error: text });
          });
        break;
      case "done":
        effects.onDone(command.action);
        break;
      case "report":
        effects.toast(command.error);
        break;
    }
  }

  return {
    /** Validate at the call site, then submit; ignored while a save is in flight. */
    submit: (action: Action, checked: () => Checked) => {
      if (current.pending || disposed) return;
      dispatch({ kind: "submit", action, checked: checked() });
    },
    busy: () => model().pending !== null,
    error: () => model().error,
  };
}
