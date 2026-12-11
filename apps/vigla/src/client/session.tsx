import { createEffect, createMemo, createSignal, For, onSettled, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import {
  localDate,
  minutesBetween,
  openSession,
  trackName,
  type ExerciseUnit,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { TodayEquipment } from "./equipment.tsx";
import { sessionEvents, type SetRow } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import { appendErrorText } from "./save-model.ts";
import { clockTime, longDay } from "./format.ts";
import { ExercisePickerSheet, SetFields, SetSheet, setDetails } from "./exercise-picker.tsx";
import { draftStorage } from "./drafts.ts";
import {
  hasInput,
  init,
  minutesText,
  parseStoredEntry,
  sessionContext,
  storedEntry,
  update,
  type Command,
  type Message,
  type Model,
} from "./session-model.ts";

/** Goal chips for the session focus; pressed ones narrow the exercise picker. */
function FocusChips(props: {
  selected: readonly string[];
  disabled: boolean;
  onToggle: (trackId: string) => void;
}) {
  const vigla = useContext(ViglaContext);

  const tracks = createMemo(() =>
    vigla
      .projection()
      .trackOrder.filter((trackId) => !vigla.projection().tracks.get(trackId)?.archived),
  );

  return (
    <>
      <div class="chips" role="group" aria-label="Session focus">
        <For each={tracks()}>
          {(trackId) => (
            <button
              type="button"
              class="toggle"
              aria-pressed={props.selected.includes(trackId) ? "true" : "false"}
              disabled={props.disabled}
              onClick={() => props.onToggle(trackId)}
            >
              {trackName(vigla.projection(), trackId).short}
            </button>
          )}
        </For>
      </div>
      <small>The exercise picker shows exercises for these goals first.</small>
    </>
  );
}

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
        ? { ok: false, error: "A session is already running. Continue it instead." }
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

/** Saved sets beyond this many fold into "Earlier sets". */
const recentSets = 3;

/**
 * A live training session: Start appends `training.session-started` now, every set is
 * saved on its own, and Finish ends the session now. The running session comes from
 * the log, so it survives a reload and shows on other devices after a sync. The set
 * being entered is kept on the device until it is saved or cancelled.
 */
export function LiveSession() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const open = createMemo(() => openSession(vigla.projection(), vigla.now()));
  const [model, setModel] = createSignal<Model>(init(null));
  const [picking, setPicking] = createSignal(false);
  const [editing, setEditing] = createSignal<string | null>(null);
  const drafts = draftStorage(vigla.user.id, "session");
  let amountInput: HTMLInputElement | undefined;
  let current = init(null);
  let disposed = false;

  /** The log as it is now, not a value still waiting for a render. */
  const context = () => sessionContext(openSession(vigla.projection(), Date.now()));

  function dispatch(message: Message) {
    if (disposed) return;
    // Transition ordering stays synchronous; Solid renders the signal later.
    const transition = update(current, message);
    current = transition.model;
    setModel(current);
    drafts.write(storedEntry(current, context()));

    for (const command of transition.commands) execute(command);
  }

  function execute(command: Command) {
    switch (command.kind) {
      case "append":
        vigla
          .append(command.drafts)
          .then(() => dispatch({ kind: "appended", requestId: command.requestId }))
          .catch((error: unknown) => {
            const text = appendErrorText(error);

            if (disposed) vigla.toast(text);
            else dispatch({ kind: "append-failed", requestId: command.requestId, error: text });
          });
        break;
      case "announce":
        vigla.toast(command.text);
        break;
      case "focus-amount":
        // After the render, so a newly shown field exists; the keyboard stays ready.
        requestAnimationFrame(() => {
          if (!disposed) amountInput?.focus();
        });
        break;
      case "leave":
        navigate("/vigla/training");
        break;
    }
  }

  /** The session the model was set up for; another one (or none) sets it up again. */
  let initialisedFor: string | null | undefined;

  function setUp() {
    const session = context();
    initialisedFor = session?.id ?? null;
    current = init(session, drafts.read(parseStoredEntry));
    setModel(current);
  }

  onSettled(() => {
    setUp();

    return () => {
      disposed = true;
    };
  });

  // Started from Today or another device, the session can reach the log after this
  // screen opened; set up its entry then. A start from here sets it up itself.
  createEffect(
    () => open()?.session.id ?? null,
    (id) => {
      if (initialisedFor === undefined || id === initialisedFor || disposed) return;

      if (current.pending) initialisedFor = id;
      else setUp();
    },
  );

  const busy = () => model().pending !== null;
  const entry = () => model().entry;

  const unitOf = (exerciseId: string): ExerciseUnit | null =>
    vigla.projection().exercises.get(exerciseId)?.unit ?? null;

  const exerciseName = (exerciseId: string) =>
    vigla.projection().exercises.get(exerciseId)?.name ?? "Unknown exercise";

  const focus = () => open()?.session.focusTrackIds ?? model().focus;

  const focusText = () => {
    const names = (open()?.session.focusTrackIds ?? []).map(
      (trackId) => trackName(vigla.projection(), trackId).short,
    );

    return names.length ? names.join(", ") : "none";
  };

  /** Saved sets, newest first, with their number in the session. */
  const savedSets = createMemo(() =>
    (open()?.sets ?? []).map((set, index) => ({ set, number: index + 1 })).reverse(),
  );

  const SetRows = (rows: { rows: { set: TrainingSet; number: number }[] }) => (
    <div class="list">
      <For each={rows.rows}>
        {(row) => (
          <button type="button" class="ex-row" onClick={() => setEditing(row.set.id)}>
            <b>
              {row.number}. {exerciseName(row.set.exerciseId)}
            </b>
            <span class="meta">
              {setDetails(row.set)}
              {row.set.edited ? " · edited" : ""}
              {row.set.note ? ` · “${row.set.note}”` : ""}
            </span>
          </button>
        )}
      </For>
    </div>
  );

  const unsavedText = () => {
    const draft = entry();

    if (!draft || !hasInput(draft)) return "";

    return [
      draft.exerciseId ? exerciseName(draft.exerciseId) : "",
      draft.amount.trim() ? `${draft.amount.trim()} ${unitOf(draft.exerciseId) ?? ""}`.trim() : "",
    ]
      .filter(Boolean)
      .join(", ");
  };

  return (
    <Screen title="Session" back="/vigla/training">
      <Show
        when={open()}
        fallback={
          <>
            <p class="note">
              Start when you begin. Each set is saved as you go, and Finish ends the session.
            </p>
            <TodayEquipment />
            <section>
              <h2 class="sec-h">Focus (optional)</h2>
              <FocusChips
                selected={model().focus}
                disabled={busy()}
                onToggle={(trackId) =>
                  dispatch({ kind: "focus-toggle", trackId, session: context() })
                }
              />
            </section>
            <Show when={model().error}>
              <p role="alert">{model().error}</p>
            </Show>
            <div class="row">
              <button
                type="button"
                class="grow"
                disabled={busy()}
                onClick={() =>
                  dispatch({ kind: "start", sessionId: crypto.randomUUID(), session: context() })
                }
              >
                Start session
              </button>
              <a role="button" class="ghost grow" href="/vigla/training/log/past">
                Log past session
              </a>
            </div>
          </>
        }
      >
        {(running) => (
          <>
            <Show
              when={!running().stale}
              fallback={
                <article class="due">
                  <span class="kicker">Session not finished</span>
                  <h2>
                    Started {longDay(localDate(running().session.startedAt))},{" "}
                    {clockTime(running().session.startedAt)}
                  </h2>
                  <p class="note">
                    {running().sets.length
                      ? `Finish it at its last set (${clockTime(running().sets.at(-1)!.loggedAt)}), or discard its ${running().sets.length === 1 ? "set" : `${running().sets.length} sets`}.`
                      : "It has no sets. Discard it to start a new one."}
                  </p>
                  <Show when={running().sets.length && unsavedText()}>
                    <p class="note">
                      The set you were entering ({unsavedText()}) was not saved. Finish at last set
                      discards it.
                    </p>
                  </Show>
                </article>
              }
            >
              <article class="due compact-status">
                <span class="kicker">
                  Session running since {clockTime(running().session.startedAt)}
                </span>
                <h2>
                  {running().sets.length} {running().sets.length === 1 ? "set" : "sets"} ·{" "}
                  {minutesText(minutesBetween(running().session.startedAt, vigla.now()))}
                </h2>
              </article>
              <Show
                when={entry()}
                fallback={
                  <button
                    type="button"
                    class="ghost"
                    disabled={busy()}
                    onClick={() => dispatch({ kind: "add-set", session: context() })}
                  >
                    + Add set
                  </button>
                }
              >
                {(draft) => (
                  <article class="set">
                    <div class="hd">
                      <h2 class="sec-h">Set {running().sets.length + 1}</h2>
                      <Show when={running().sets.length}>
                        <button
                          type="button"
                          class="plain compact"
                          disabled={busy()}
                          onClick={() => dispatch({ kind: "cancel-set" })}
                        >
                          Cancel
                        </button>
                      </Show>
                    </div>
                    <button
                      type="button"
                      class="ghost pick"
                      disabled={busy()}
                      onClick={() => setPicking(true)}
                    >
                      <span class="visually-hidden">Exercise: </span>
                      <span class="grow">
                        {draft().exerciseId ? exerciseName(draft().exerciseId) : "Choose exercise"}
                      </span>
                      <Show when={draft().exerciseId}>
                        <small aria-hidden="true">Change</small>
                      </Show>
                    </button>
                    <SetFields
                      unit={draft().exerciseId ? unitOf(draft().exerciseId) : null}
                      value={draft()}
                      disabled={busy()}
                      amountRef={(element) => {
                        amountInput = element;
                      }}
                      onInput={(field, text) => dispatch({ kind: "input", field, text })}
                    />
                    <Show when={model().error}>
                      <p role="alert">{model().error}</p>
                    </Show>
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() =>
                        dispatch({
                          kind: "save-set",
                          setId: crypto.randomUUID(),
                          unit: current.entry?.exerciseId ? unitOf(current.entry.exerciseId) : null,
                          session: context(),
                        })
                      }
                    >
                      Save set
                    </button>
                  </article>
                )}
              </Show>
              <details class="fold" open={!running().sets.length}>
                <summary>Focus: {focusText()}</summary>
                <FocusChips
                  selected={running().session.focusTrackIds}
                  disabled={busy()}
                  onToggle={(trackId) =>
                    dispatch({ kind: "focus-toggle", trackId, session: context() })
                  }
                />
              </details>
              <details class="fold">
                <summary>Equipment today</summary>
                <TodayEquipment />
              </details>
            </Show>
            <Show when={savedSets().length}>
              <section>
                <h2 class="sec-h">Saved sets</h2>
                <SetRows rows={savedSets().slice(0, recentSets)} />
                <Show when={savedSets().length > recentSets}>
                  <details class="fold">
                    <summary>Earlier sets ({savedSets().length - recentSets})</summary>
                    <SetRows rows={savedSets().slice(recentSets)} />
                  </details>
                </Show>
              </section>
            </Show>
            <Show when={running().stale || !entry()}>
              <Show when={model().error}>
                <p role="alert">{model().error}</p>
              </Show>
            </Show>
            <Show
              when={model().confirmDiscard}
              fallback={
                <div class="row">
                  <Show when={!running().stale || running().sets.length}>
                    <button
                      type="button"
                      class="grow"
                      disabled={busy()}
                      onClick={() =>
                        dispatch({ kind: "finish", now: Date.now(), session: context() })
                      }
                    >
                      {running().stale ? "Finish at last set" : "Finish session"}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="ghost grow"
                    disabled={busy()}
                    onClick={() => dispatch({ kind: "discard-open" })}
                  >
                    Discard…
                  </button>
                </div>
              }
            >
              <div class="stack">
                <p>Discard this session? Its sets are voided and it leaves no entry.</p>
                <div class="row">
                  <button
                    type="button"
                    class="grow"
                    disabled={busy()}
                    onClick={() => dispatch({ kind: "discard-confirm", session: context() })}
                  >
                    Discard session
                  </button>
                  <button
                    type="button"
                    class="ghost grow"
                    onClick={() => dispatch({ kind: "discard-cancel" })}
                  >
                    Keep
                  </button>
                </div>
              </div>
            </Show>
          </>
        )}
      </Show>
      <ExercisePickerSheet
        open={picking()}
        focusTrackIds={focus()}
        onPick={(exerciseId) => {
          dispatch({
            kind: "pick",
            exerciseId,
            unit: unitOf(exerciseId),
            currentUnit: current.entry?.exerciseId ? unitOf(current.entry.exerciseId) : null,
          });
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      <SetSheet setId={editing()} onClose={() => setEditing(null)} />
    </Screen>
  );
}

let rowCounter = 0;

function newRow(previous?: SetRow): SetRow {
  rowCounter++;

  return {
    key: `row-${rowCounter}`,
    exerciseId: previous?.exerciseId ?? "",
    amount: "",
    load: previous?.load ?? "",
    rpe: "",
    note: "",
  };
}

/** Backfill a session that was not logged live: date, length and sets at once. */
export function PastSession() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const [date, setDate] = createSignal(() => vigla.today());
  const [length, setLength] = createSignal("30");
  const [rows, setRows] = createSignal<SetRow[]>([newRow()]);
  const [picking, setPicking] = createSignal<string | null>(null);

  const action = createSaveAction<{ sets: number }>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: ({ sets }) => {
      vigla.toast(`Session with ${sets} ${sets === 1 ? "set" : "sets"} saved`);
      navigate("/vigla/training");
    },
  });

  const hasExercises = createMemo(() =>
    [...vigla.projection().exercises.values()].some((exercise) => !exercise.archived),
  );

  const unitOf = (exerciseId: string): ExerciseUnit | null =>
    vigla.projection().exercises.get(exerciseId)?.unit ?? null;

  const change = (key: string, patch: Partial<SetRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  function save() {
    action.submit({ sets: rows().length }, () => {
      const time = new Date();
      const isToday = date() === vigla.today();

      return sessionEvents(
        { date: date(), minutes: length(), rows: rows() },
        { sessionId: crypto.randomUUID(), setIds: rows().map(() => crypto.randomUUID()) },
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
        <div class="row">
          <label class="grow">
            Date
            <input
              type="date"
              value={date()}
              max={vigla.today()}
              onInput={(event) => setDate(event.currentTarget.value)}
            />
          </label>
          <label class="minutes">
            Minutes
            <input
              inputmode="numeric"
              value={length()}
              onInput={(event) => setLength(event.currentTarget.value)}
            />
          </label>
        </div>
        <section>
          <h2 class="sec-h">Sets</h2>
          <For each={rows()} keyed={(row) => row.key}>
            {(row, index) => (
              <article class="set">
                <div class="hd">
                  <b>Set {index() + 1}</b>
                  <button
                    type="button"
                    class="plain compact"
                    disabled={rows().length === 1}
                    onClick={() =>
                      setRows((current) => current.filter((entry) => entry.key !== row().key))
                    }
                  >
                    Remove
                  </button>
                </div>
                <button type="button" class="ghost pick" onClick={() => setPicking(row().key)}>
                  <span class="visually-hidden">Set {index() + 1} exercise: </span>
                  {row().exerciseId
                    ? (vigla.projection().exercises.get(row().exerciseId)?.name ??
                      "Unknown exercise")
                    : "Choose exercise"}
                </button>
                <SetFields
                  unit={row().exerciseId ? unitOf(row().exerciseId) : null}
                  value={row()}
                  onInput={(field, text) => change(row().key, { [field]: text })}
                />
              </article>
            )}
          </For>
        </section>
        <button
          type="button"
          class="ghost"
          onClick={() => setRows((current) => [...current, newRow(current.at(-1))])}
        >
          + Add set
        </button>
        <Show when={action.error()}>
          <p role="alert">{action.error()}</p>
        </Show>
        <button type="button" disabled={action.busy()} onClick={save}>
          Save session
        </button>
      </Show>
      <ExercisePickerSheet
        open={picking() !== null}
        focusTrackIds={[]}
        ignoreEquipment
        onPick={(exerciseId) => {
          const key = picking();

          if (key) change(key, { exerciseId });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </Screen>
  );
}
