import { createMemo, createSignal, For, onSettled, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { ExerciseUnit } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { sessionEvents } from "./set-events.ts";
import { createSaveAction } from "./save-action.ts";
import { ExercisePickerSheet, SetFields } from "./exercise-picker.tsx";
import { draftStorage } from "./drafts.ts";
import {
  hasInput as hasPastInput,
  init as initPast,
  parseStoredForm,
  storedForm,
  update as updatePast,
  type Message as PastMessage,
  type Model as PastModel,
} from "./past-session-model.ts";

/**
 * Backfill a session that was not logged live: date, length and sets at once. The
 * form stays on the device until it is saved or discarded.
 */
export function PastSession() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const drafts = draftStorage(vigla.user.id, "past-session");
  const [model, setModel] = createSignal<PastModel | null>(null);
  const [picking, setPicking] = createSignal<string | null>(null);
  let current: PastModel | null = null;

  function dispatch(message: PastMessage) {
    if (!current) return;
    current = updatePast(current, message);
    setModel(current);
    drafts.write(storedForm(current, vigla.today()));
  }

  onSettled(() => {
    current = initPast(vigla.today(), drafts.read(parseStoredForm));
    setModel(current);
  });

  const action = createSaveAction<{ sets: number }>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: ({ sets }) => {
      dispatch({ kind: "reset", today: vigla.today() });
      vigla.toast(`Session with ${sets} ${sets === 1 ? "set" : "sets"} saved`);
      navigate("/vigla/training");
    },
  });

  const hasExercises = createMemo(() =>
    [...vigla.projection().exercises.values()].some((exercise) => !exercise.archived),
  );

  const unitOf = (exerciseId: string): ExerciseUnit | null =>
    vigla.projection().exercises.get(exerciseId)?.unit ?? null;

  function save() {
    const form = current;

    if (!form) return;
    action.submit({ sets: form.rows.length }, () => {
      const time = new Date();
      const isToday = form.date === vigla.today();

      return sessionEvents(
        { date: form.date, time: form.time, minutes: form.minutes, rows: form.rows },
        {
          sessionId: crypto.randomUUID(),
          setIds: form.rows.map(() => crypto.randomUUID()),
        },
        {
          time: isToday
            ? `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}:00`
            : "12:00:00",
          offsetMinutes: -time.getTimezoneOffset(),
        },
        unitOf,
      );
    });
  }

  function discard() {
    dispatch({ kind: "reset", today: vigla.today() });
    navigate("/vigla/training");
  }

  return (
    <Screen title="Log past session" back="/vigla/training">
      <Show
        when={hasExercises()}
        fallback={
          <article class="stack">
            <p>Add exercises first, then log their sets here.</p>
            <a role="button" href="/vigla/manage">
              Manage exercises
            </a>
          </article>
        }
      >
        <Show when={model()}>
          {(form) => (
            <>
              <label>
                Date
                <input
                  type="date"
                  value={form().date}
                  max={vigla.today()}
                  onInput={(event) =>
                    dispatch({
                      kind: "date",
                      text: event.currentTarget.value,
                    })
                  }
                />
              </label>
              <div class="row">
                <label class="grow">
                  Start time (optional)
                  <input
                    type="time"
                    value={form().time}
                    onInput={(event) =>
                      dispatch({
                        kind: "time",
                        text: event.currentTarget.value,
                      })
                    }
                  />
                </label>
                <label class="minutes">
                  Minutes
                  <input
                    inputmode="numeric"
                    value={form().minutes}
                    onInput={(event) =>
                      dispatch({
                        kind: "minutes",
                        text: event.currentTarget.value,
                      })
                    }
                  />
                </label>
              </div>
              <section>
                <h2 class="sec-h">Sets</h2>
                <For each={form().rows} keyed={(row) => row.key}>
                  {(row, index) => (
                    <article class="set">
                      <div class="hd">
                        <b>Set {index() + 1}</b>
                        <button
                          type="button"
                          class="plain compact"
                          disabled={form().rows.length === 1}
                          onClick={() => dispatch({ kind: "row-remove", key: row().key })}
                        >
                          Remove
                          <span class="visually-hidden"> set {index() + 1}</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        class="ghost pick"
                        onClick={() => setPicking(row().key)}
                      >
                        <span class="visually-hidden">Set {index() + 1} exercise: </span>
                        {row().exerciseId
                          ? (vigla.projection().exercises.get(row().exerciseId)?.name ??
                            "Unknown exercise")
                          : "Choose exercise"}
                      </button>
                      <SetFields
                        unit={row().exerciseId ? unitOf(row().exerciseId) : null}
                        value={row()}
                        exerciseId={row().exerciseId}
                        onInput={(field, text) =>
                          dispatch({
                            kind: "row-input",
                            key: row().key,
                            field,
                            text,
                          })
                        }
                      />
                    </article>
                  )}
                </For>
              </section>
              <button type="button" class="ghost" onClick={() => dispatch({ kind: "row-add" })}>
                + Add set
              </button>
              <Show when={action.error()}>
                <p role="alert">{action.error()}</p>
              </Show>
              <button type="button" disabled={action.busy()} onClick={save}>
                Save session
              </button>
              <Show when={hasPastInput(form(), vigla.today())}>
                <Show
                  when={form().confirmDiscard}
                  fallback={
                    <button
                      type="button"
                      class="ghost"
                      disabled={action.busy()}
                      onClick={() => dispatch({ kind: "discard-open" })}
                    >
                      Discard…
                    </button>
                  }
                >
                  <div class="stack confirm">
                    <p>Discard this past session? What you typed is lost.</p>
                    <div class="row">
                      <button type="button" class="grow" onClick={discard}>
                        Discard
                      </button>
                      <button
                        type="button"
                        class="ghost grow"
                        onClick={() => dispatch({ kind: "keep" })}
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                </Show>
              </Show>
            </>
          )}
        </Show>
      </Show>
      <ExercisePickerSheet
        open={picking() !== null}
        focusTrackIds={[]}
        ignoreEquipment
        onPick={(exerciseId) => {
          const key = picking();

          if (key) dispatch({ kind: "row-pick", key, exerciseId });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </Screen>
  );
}
