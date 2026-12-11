import {
  createEffect,
  createMemo,
  createSignal,
  flush,
  For,
  onSettled,
  Show,
  useContext,
} from "solid-js";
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
import { TodayEquipment, TodayEquipmentText } from "./equipment.tsx";
import { sessionEvents } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import { appendErrorText } from "./save-model.ts";
import { clockTime, longDay } from "./format.ts";
import { ExercisePickerSheet, SetFields, SetSheet, setDetails } from "./exercise-picker.tsx";
import { draftStorage } from "./drafts.ts";
import { effortText, typedRpe } from "./effort.ts";
import {
  canSave,
  hasInput,
  init,
  minutesText,
  parseStoredEntries,
  sessionContext,
  keepEntry,
  update,
  type Command,
  type Message,
  type Model,
} from "./session-model.ts";
import {
  hasInput as hasPastInput,
  init as initPast,
  parseStoredForm,
  storedForm,
  update as updatePast,
  type Message as PastMessage,
  type Model as PastModel,
} from "./past-session-model.ts";
import { clockText, stopwatchMs, type Stopwatch } from "./stopwatch.ts";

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

/** Saved sets beyond this many fold into "Earlier sets". */
const recentSets = 3;

/**
 * An optional stopwatch for a timed set. Stopping it fills the seconds unless they
 * were typed; a typed value wins, as on test days.
 */
export function SetStopwatch(props: {
  stopwatch: Stopwatch;
  amountTyped: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onReset: () => void;
}) {
  const [now, setNow] = createSignal(Date.now());

  // Tick only while it runs; a stored start time keeps it running across reloads.
  createEffect(
    () => props.stopwatch.running,
    (running) => {
      if (!running) return;
      setNow(Date.now());
      const timer = setInterval(() => setNow(Date.now()), 100);

      return () => clearInterval(timer);
    },
  );

  const elapsed = () => stopwatchMs(props.stopwatch, now());

  return (
    <div class="set-watch">
      <div class="row">
        <b class="num grow" role="timer" aria-label="Set stopwatch">
          {clockText(elapsed())}
        </b>
        <button
          type="button"
          class="compact"
          disabled={props.disabled}
          onClick={() => props.onToggle()}
        >
          {props.stopwatch.running ? "Stop" : elapsed() ? "Resume" : "Start"}
          <span class="visually-hidden"> stopwatch</span>
        </button>
        <button
          type="button"
          class="ghost compact"
          disabled={props.disabled || (!props.stopwatch.running && !elapsed())}
          onClick={() => props.onReset()}
        >
          Reset<span class="visually-hidden"> stopwatch</span>
        </button>
      </div>
      {/* Only when the two disagree, to keep Save set in reach on small phones. */}
      <Show when={props.amountTyped && (props.stopwatch.running || elapsed())}>
        <small>The typed seconds are saved. Clear them to use the stopwatch.</small>
      </Show>
    </div>
  );
}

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
    const kept = keepEntry(drafts.read(parseStoredEntries) ?? [], current, context());
    drafts.write(kept.length ? kept : null);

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
            else
              dispatch({
                kind: "append-failed",
                requestId: command.requestId,
                error: text,
              });
          });
        break;
      case "announce":
        vigla.toast(command.text);
        break;
      case "focus-amount":
        // Render now and focus inside the tap, so a phone opens its keyboard; focusing
        // later, after the tap, would leave the keyboard closed on iOS.
        flush();
        amountInput?.focus();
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
    const stored = drafts.read(parseStoredEntries) ?? [];
    current = init(session, stored.find((item) => item.sessionId === session?.id) ?? null);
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

  // The first saved set folds focus and equipment into one line. The page is often
  // scrolled down to Save set by then, which would leave that line and the status out
  // of view; show the screen from the top, with the next set right below them.
  const hasSets = createMemo(() => (open()?.sets.length ?? 0) > 0);

  createEffect(hasSets, (now, before) => {
    if (now && before === false) window.scrollTo({ top: 0 });
  });

  const busy = () => model().pending !== null;
  const entry = () => model().entry;

  const unitOf = (exerciseId: string): ExerciseUnit | null =>
    vigla.projection().exercises.get(exerciseId)?.unit ?? null;

  const entryUnit = () => {
    const exerciseId = current.entry?.input.exerciseId;

    return exerciseId ? unitOf(exerciseId) : null;
  };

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

  /** Focus and "Today I have…": what the exercise picker offers, chosen first. */
  const Setup = (props: { selected: readonly string[] }) => (
    <>
      <section>
        <h2 class="sec-h">Focus (optional)</h2>
        <FocusChips
          selected={props.selected}
          disabled={busy()}
          onToggle={(trackId) =>
            dispatch({
              kind: "focus-toggle",
              trackId,
              session: context(),
            })
          }
        />
      </section>
      <TodayEquipment />
    </>
  );

  /** "Pull-ups, 8 reps, +5 kg", the set being entered. */
  const unsavedText = () => {
    const draft = entry();

    if (!draft || !hasInput(draft)) return "";
    const { input } = draft;
    const unit = input.exerciseId ? unitOf(input.exerciseId) : null;

    return [
      input.exerciseId ? exerciseName(input.exerciseId) : "no exercise",
      input.amount.trim() ? `${input.amount.trim()} ${unit === "seconds" ? "s" : "reps"}` : "",
      draft.stopwatch.running ? "stopwatch running" : "",
      input.load.trim() ? `${input.load.trim()} kg` : "",
      typedRpe(input.rpe) !== null ? effortText(unit, typedRpe(input.rpe)!) : "",
      input.note.trim() ? `“${input.note.trim()}”` : "",
    ]
      .filter(Boolean)
      .join(", ");
  };

  const errorAt = (at: "entry" | "end") => {
    const error = model().error;

    if (!error) return "";

    // Without an open entry, its errors show next to Finish.
    return error.at === at || (at === "end" && !entry()) ? error.text : "";
  };

  const save = (kind: "save-set" | "finish-save") =>
    dispatch({
      kind,
      setId: crypto.randomUUID(),
      unit: entryUnit(),
      now: Date.now(),
      session: context(),
    });

  return (
    <Screen title="Session" back="/vigla/training">
      <Show
        when={open()}
        fallback={
          <>
            <p class="note">
              Start when you begin. Each set is saved as you go, and Finish ends the session.
            </p>
            <Setup selected={model().focus} />
            <Show when={model().error}>
              <p role="alert">{model().error!.text}</p>
            </Show>
            <div class="row">
              <button
                type="button"
                class="grow"
                disabled={busy()}
                onClick={() =>
                  dispatch({
                    kind: "start",
                    sessionId: crypto.randomUUID(),
                    session: context(),
                  })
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
                      : unsavedText()
                        ? "It has no saved sets."
                        : "It has no sets. Discard it to start a new one."}
                  </p>
                  <Show when={unsavedText()}>
                    <p class="note">
                      The set you were entering ({unsavedText()}) was not saved.{" "}
                      {canSave(entry(), entryUnit())
                        ? `Save it and finish keeps it, at ${clockTime(running().sets.at(-1)?.loggedAt ?? running().session.startedAt)}${running().sets.length ? "; Finish at last set discards it" : ""}.`
                        : running().sets.length
                          ? "It is incomplete; Finish at last set discards it."
                          : "It is incomplete and cannot be saved."}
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
                {/* From the first saved set on, focus and equipment share one line of the
                    status that expands in place, so the next set stays at the top. */}
                <Show when={hasSets()}>
                  <details class="setup">
                    <summary>
                      <span class="line">
                        Focus: {focusText()} · <TodayEquipmentText />
                      </span>
                    </summary>
                    <Setup selected={running().session.focusTrackIds} />
                  </details>
                </Show>
              </article>
              {/* Before it, they are open above the set: they decide what the picker offers. */}
              <Show when={!hasSets()}>
                <Setup selected={running().session.focusTrackIds} />
              </Show>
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
                      <Show when={running().sets.length && model().confirm !== "cancel-set"}>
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
                    <Show when={model().confirm === "cancel-set"}>
                      <div class="stack confirm">
                        <p>Discard this set ({unsavedText()})?</p>
                        <div class="row">
                          <button
                            type="button"
                            class="grow"
                            onClick={() => dispatch({ kind: "cancel-set-confirm" })}
                          >
                            Discard set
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
                    <button
                      type="button"
                      class="ghost pick"
                      disabled={busy()}
                      onClick={() => setPicking(true)}
                    >
                      <span class="visually-hidden">Exercise: </span>
                      <span class="grow">
                        {draft().input.exerciseId
                          ? exerciseName(draft().input.exerciseId)
                          : "Choose exercise"}
                      </span>
                      <Show when={draft().input.exerciseId}>
                        <small aria-hidden="true">Change</small>
                      </Show>
                    </button>
                    <SetFields
                      unit={draft().input.exerciseId ? unitOf(draft().input.exerciseId) : null}
                      value={draft().input}
                      entryKey={running().sets.length}
                      amountRef={(element) => {
                        amountInput = element;
                      }}
                      onInput={(field, text) => dispatch({ kind: "input", field, text })}
                    >
                      <Show
                        when={
                          draft().input.exerciseId && unitOf(draft().input.exerciseId) === "seconds"
                        }
                      >
                        <SetStopwatch
                          stopwatch={draft().stopwatch}
                          amountTyped={draft().amountTyped}
                          onToggle={() =>
                            dispatch({
                              kind: "stopwatch-toggle",
                              now: Date.now(),
                            })
                          }
                          onReset={() => dispatch({ kind: "stopwatch-reset" })}
                        />
                      </Show>
                    </SetFields>
                    <Show when={errorAt("entry")}>
                      <p role="alert">{errorAt("entry")}</p>
                    </Show>
                    <button type="button" disabled={busy()} onClick={() => save("save-set")}>
                      Save set
                    </button>
                  </article>
                )}
              </Show>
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
            <Show when={errorAt("end")}>
              <p role="alert">{errorAt("end")}</p>
            </Show>
            <Show when={model().confirm === "finish"}>
              <div class="stack confirm">
                <p>
                  Set {running().sets.length + 1} is not saved ({unsavedText()}
                  ).
                  {running().sets.length ? " Save it, or discard it and finish." : ""}
                </p>
                <button type="button" disabled={busy()} onClick={() => save("finish-save")}>
                  Save set and finish
                </button>
                <div class="row">
                  <Show when={running().sets.length}>
                    <button
                      type="button"
                      class="ghost grow"
                      disabled={busy()}
                      onClick={() =>
                        dispatch({
                          kind: "finish-discard",
                          now: Date.now(),
                          session: context(),
                        })
                      }
                    >
                      Discard set and finish
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="ghost grow"
                    onClick={() => dispatch({ kind: "keep" })}
                  >
                    Keep entering
                  </button>
                </div>
              </div>
            </Show>
            <Show
              when={model().confirm === "discard"}
              fallback={
                <Show when={model().confirm !== "finish"}>
                  <div class="row">
                    <Show when={running().stale && unsavedText() && canSave(entry(), entryUnit())}>
                      <button
                        type="button"
                        class="grow"
                        disabled={busy()}
                        onClick={() => save("finish-save")}
                      >
                        Save it and finish
                      </button>
                    </Show>
                    <Show when={!running().stale || running().sets.length}>
                      <button
                        type="button"
                        class={{
                          grow: true,
                          ghost: !!(running().stale && unsavedText()),
                        }}
                        disabled={busy()}
                        onClick={() =>
                          dispatch({
                            kind: "finish",
                            now: Date.now(),
                            session: context(),
                          })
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
                </Show>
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
                    onClick={() => dispatch({ kind: "keep" })}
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
          // Close the sheet first, so the amount field can take focus within this tap.
          setPicking(false);
          flush();
          dispatch({ kind: "pick", exerciseId });
        }}
        onClose={() => setPicking(false)}
      />
      <SetSheet setId={editing()} onClose={() => setEditing(null)} />
    </Screen>
  );
}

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
