import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useParams } from "@solidjs/router";
import { liveSets, localDate, minutesBetween, openSession, sessionEnd } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { SetSheet, setDetails } from "./exercise-picker.tsx";
import { clockTime, longDay } from "./format.ts";
import { minutesText } from "./session-model.ts";

/**
 * One session from the history, set by set. Tapping a set opens the same sheet as in
 * the live session, to correct or void it, also for finished and past sessions.
 */
export function SessionDetail() {
  const vigla = useContext(ViglaContext);
  const params = useParams<{ sessionId: string }>();
  const [editing, setEditing] = createSignal<string | null>(null);
  const session = createMemo(() => vigla.projection().sessions.get(params.sessionId) ?? null);

  const sets = createMemo(() => {
    const current = session();

    return current ? liveSets(vigla.projection(), current) : [];
  });

  const running = () => {
    const open = openSession(vigla.projection(), vigla.now());

    return !!open && !open.stale && open.session.id === params.sessionId;
  };

  const exerciseName = (exerciseId: string) =>
    vigla.projection().exercises.get(exerciseId)?.name ?? "Unknown exercise";

  return (
    <Screen title="Session" back="/vigla/training">
      <Show
        when={session()}
        fallback={
          <article class="stack">
            <p>This session is not in the log.</p>
            <a href="/vigla/training">Back to Training</a>
          </article>
        }
      >
        {(current) => (
          <>
            <section>
              <h2>{longDay(localDate(current().startedAt))}</h2>
              <p class="note">
                {clockTime(current().startedAt)}
                {running()
                  ? " · running"
                  : ` – ${clockTime(sessionEnd(vigla.projection(), current()))} · ${minutesText(
                      minutesBetween(
                        current().startedAt,
                        sessionEnd(vigla.projection(), current()),
                      ),
                    )}`}
              </p>
            </section>
            <Show when={running()}>
              <a role="button" href="/vigla/training/log">
                Continue session
              </a>
            </Show>
            <section>
              <h2 class="sec-h">Sets</h2>
              <Show
                when={sets().length}
                fallback={<p class="note">This session has no sets left.</p>}
              >
                <p class="note">Tap a set to correct or void it.</p>
                <div class="list">
                  <For each={sets()}>
                    {(set, index) => (
                      <button type="button" class="ex-row" onClick={() => setEditing(set.id)}>
                        <b>
                          {index() + 1}. {exerciseName(set.exerciseId)}
                        </b>
                        <span class="meta">
                          {clockTime(set.loggedAt)} · {setDetails(set)}
                          {set.edited ? " · edited" : ""}
                          {set.note ? ` · “${set.note}”` : ""}
                        </span>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </section>
          </>
        )}
      </Show>
      <SetSheet setId={editing()} onClose={() => setEditing(null)} />
    </Screen>
  );
}
