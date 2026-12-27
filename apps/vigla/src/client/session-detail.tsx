import { createMemo, createSignal, flush, For, Show, useContext } from "solid-js";
import { useParams } from "@solidjs/router";
import { liveSets, localDate, minutesBetween, openSession, sessionEnd } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { ExercisePickerSheet, SetFields, SetSheet } from "./exercise-picker.tsx";
import { addedSetEvents, hasSetInput, withExercise, type SetInput } from "./set-events.ts";
import { createSaveAction } from "./save-action.ts";
import { clockTime, longDay, setDetails } from "./format.ts";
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
                {(() => {
                  const end = sessionEnd(vigla.projection(), current());
                  const length = minutesText(minutesBetween(current().startedAt, end));

                  if (running()) return `${clockTime(current().startedAt)} · running`;

                  // A past session logged without a start time shows only its length.
                  return current().timeKnown
                    ? `${clockTime(current().startedAt)} – ${clockTime(end)} · ${length}`
                    : `${length}, start time not given`;
                })()}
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
                          {current().timeKnown ? `${clockTime(set.loggedAt)} · ` : ""}
                          {setDetails(set)}
                          {set.edited ? " · edited" : ""}
                          {set.note ? ` · “${set.note}”` : ""}
                        </span>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </section>
            <Show when={current().finishedAt && !running()}>
              <AddSet sessionId={current().id} />
            </Show>
          </>
        )}
      </Show>
      <SetSheet setId={editing()} onClose={() => setEditing(null)} />
    </Screen>
  );
}

const emptySet = (exerciseId = "", load = ""): SetInput => ({
  exerciseId,
  amount: "",
  load,
  rpe: "",
  note: "",
});

/**
 * Add a forgotten set to a finished session, with the same fields and picker as the
 * live session. It is logged at the session's end (see `addedSetEvents`).
 */
function AddSet(props: { sessionId: string }) {
  const vigla = useContext(ViglaContext);
  const [entry, setEntry] = createSignal<SetInput | null>(null);
  const [prefillLoad, setPrefillLoad] = createSignal("");
  const [confirmCancel, setConfirmCancel] = createSignal(false);
  const [picking, setPicking] = createSignal(false);
  let amountInput: HTMLInputElement | undefined;

  const session = () => vigla.projection().sessions.get(props.sessionId) ?? null;

  const unitOf = (exerciseId: string) => vigla.projection().exercises.get(exerciseId)?.unit ?? null;

  const action = createSaveAction<number>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (number) => {
      setEntry(null);
      vigla.toast(`Set ${number} added`);
    },
  });

  function open() {
    // Starts with the session's last exercise and load, like the next live set.
    const current = session();
    const last = current ? liveSets(vigla.projection(), current).at(-1) : undefined;
    const load = last?.loadKg === null || last?.loadKg === undefined ? "" : String(last.loadKg);

    setEntry(emptySet(last?.exerciseId, load));
    setPrefillLoad(load);
    setConfirmCancel(false);
    flush();
    amountInput?.focus();
  }

  function save() {
    const current = session();
    const input = entry();

    if (!current || !input) return;
    const number = liveSets(vigla.projection(), current).length + 1;

    action.submit(number, () =>
      addedSetEvents(
        input,
        input.exerciseId ? unitOf(input.exerciseId) : null,
        current,
        crypto.randomUUID(),
        `Set ${number}: `,
      ),
    );
  }

  function cancel() {
    const input = entry();

    if (input && hasSetInput(input, prefillLoad()) && !confirmCancel()) setConfirmCancel(true);
    else setEntry(null);
  }

  return (
    <>
      <Show
        when={entry()}
        fallback={
          <button type="button" class="ghost" onClick={open}>
            + Add set
          </button>
        }
      >
        {(input) => (
          <article class="set">
            <div class="hd">
              <h2 class="sec-h">Add a set</h2>
              <Show when={!confirmCancel()}>
                <button type="button" class="plain compact" onClick={cancel}>
                  Cancel
                </button>
              </Show>
            </div>
            <Show when={confirmCancel()}>
              <div class="stack confirm">
                <p>Discard this set?</p>
                <div class="row">
                  <button type="button" class="grow" onClick={cancel}>
                    Discard set
                  </button>
                  <button type="button" class="ghost grow" onClick={() => setConfirmCancel(false)}>
                    Keep
                  </button>
                </div>
              </div>
            </Show>
            <button type="button" class="ghost pick" onClick={() => setPicking(true)}>
              <span class="visually-hidden">Exercise: </span>
              <span class="grow">
                {input().exerciseId
                  ? (vigla.projection().exercises.get(input().exerciseId)?.name ??
                    "Unknown exercise")
                  : "Choose exercise"}
              </span>
            </button>
            <SetFields
              unit={input().exerciseId ? unitOf(input().exerciseId) : null}
              value={input()}
              exerciseId={input().exerciseId}
              amountRef={(element) => {
                amountInput = element;
              }}
              onInput={(field, text) => {
                const current = entry();

                if (current) setEntry({ ...current, [field]: text });
              }}
            />
            <Show when={session()?.finishedAt}>
              {(end) => <p class="note">It is logged at the session's end, {clockTime(end())}.</p>}
            </Show>
            <Show when={action.error()}>
              <p role="alert">{action.error()}</p>
            </Show>
            <button type="button" disabled={action.busy()} onClick={save}>
              Save set
            </button>
          </article>
        )}
      </Show>
      <ExercisePickerSheet
        open={picking()}
        focusTrackIds={session()?.focusTrackIds ?? []}
        sessionId={session()?.id ?? null}
        ignoreEquipment
        onPick={(exerciseId) => {
          setPicking(false);
          const current = entry();

          if (current) {
            const next = withExercise(current, exerciseId);
            setEntry(next);

            if (next !== current && current.exerciseId) setPrefillLoad("");
          }

          flush();
          amountInput?.focus();
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
