import { createMemo, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { openSession } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { createSaveAction } from "./save-action.ts";
import { clockTime } from "./format.ts";

/**
 * Start or continue a session from Today and every Training view. Start appends
 * `training.session-started` at once, re-checked against the log at the tap.
 */
export function SessionCard() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const running = createMemo(() => openSession(vigla.projection(), vigla.now()));

  const starting = createSaveAction<"start">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: () => navigate("/vigla/training/log"),
  });

  function start() {
    starting.submit("start", () =>
      openSession(vigla.projection(), Date.now())
        ? {
            ok: false,
            error: "A session is already running. Continue it instead.",
          }
        : {
            ok: true,
            value: [
              {
                type: "training.session-started",
                payload: { sessionId: crypto.randomUUID() },
              },
            ],
          },
    );
  }

  return (
    <Show
      when={running()}
      fallback={
        <div class="stack">
          <div class="row">
            <button type="button" class="grow" disabled={starting.busy()} onClick={start}>
              Start session
            </button>
            <a role="button" class="ghost grow" href="/vigla/training/log/past">
              Log past session
            </a>
          </div>
          <Show when={starting.error()}>
            <p role="alert">{starting.error()}</p>
          </Show>
        </div>
      }
    >
      {(open) => (
        <article class="due">
          <span class="kicker">
            {open().stale
              ? "Training session not finished"
              : `Session running since ${clockTime(open().session.startedAt)}`}
          </span>
          <a role="button" href="/vigla/training/log">
            {open().stale ? "Finish or discard" : "Continue session"}
          </a>
        </article>
      )}
    </Show>
  );
}
