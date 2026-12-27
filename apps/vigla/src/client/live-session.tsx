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
  lastSets,
  localDate,
  minutesBetween,
  openSession,
  trackName,
  type ExerciseUnit,
  type OpenSession,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { TodayEquipment, TodayEquipmentText } from "./equipment.tsx";
import { appendErrorText } from "./save-model.ts";
import { clockTime, loadText, longDay, restText, setAmountText, setDetails } from "./format.ts";
import { ExercisePickerSheet, SetFields, SetSheet } from "./exercise-picker.tsx";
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
import { SetStopwatch } from "./set-stopwatch.tsx";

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
  let startButton: HTMLButtonElement | undefined;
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

    for (const command of transition.commands) execute(command);
  }

  function execute(command: Command) {
    switch (command.kind) {
      case "persist-draft": {
        // Written before the append starts, so a reload in between finds the set.
        const kept = keepEntry(
          drafts.read(parseStoredEntries) ?? [],
          command.sessionId,
          command.draft,
        );

        drafts.write(kept.length ? kept : null);
        break;
      }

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
      case "announce-error":
        vigla.toast(command.text, "error");
        break;
      case "focus-entry":
        // Render now and focus inside the tap, so a phone opens its keyboard; focusing
        // later, after the tap, would leave the keyboard closed on iOS. A timed set
        // starts with its stopwatch, which needs no keyboard.
        flush();

        if (entryUnit() === "seconds") startButton?.focus();
        else amountInput?.focus();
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

  /** "last 45 s · +5 kg", what to compare the set being entered with. */
  const latest = createMemo(() => lastSets(vigla.projection()));

  const lastText = () => {
    const last = latest().get(entry()?.input.exerciseId ?? "");

    return last
      ? `last ${setAmountText(last)}${last.loadKg === null ? "" : ` · ${loadText(last.loadKg)}`}`
      : "";
  };

  /** Save set complained about the amount, not about the exercise or the load. */
  const amountInvalid = () => {
    const draft = entry();

    if (model().error?.at !== "entry" || !draft?.input.exerciseId) return false;

    return !canSave(
      { ...draft, input: { ...draft.input, load: "", rpe: "", note: "" } },
      unitOf(draft.input.exerciseId),
    );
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

  /** A sent set that failed to save, waiting apart from the next entry. */
  const failedSet = () => {
    const sent = model().submitted;

    return sent?.status.kind === "failed" ? { ...sent, error: sent.status.error } : null;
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
                <StaleNotice
                  running={running()}
                  unsavedText={unsavedText()}
                  canSaveEntry={canSave(entry(), entryUnit())}
                />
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
              <Show when={failedSet()}>
                {(failed) => (
                  <div class="stack confirm" role="alert">
                    <p>
                      Set {failed().number} was not saved (
                      {exerciseName(failed().entry.input.exerciseId)},{" "}
                      {failed().entry.input.amount.trim() || "no amount"}
                      {unitOf(failed().entry.input.exerciseId) === "seconds"
                        ? " s"
                        : " reps"}).{" "}
                      {failed().error}
                    </p>
                    <div class="row">
                      <button
                        type="button"
                        class="grow"
                        disabled={busy()}
                        onClick={() =>
                          dispatch({
                            kind: "retry-submitted",
                            unit: unitOf(failed().entry.input.exerciseId),
                            session: context(),
                          })
                        }
                      >
                        Save it again
                      </button>
                      <button
                        type="button"
                        class="ghost grow"
                        disabled={busy()}
                        onClick={() => dispatch({ kind: "drop-submitted" })}
                      >
                        Discard set {failed().number}
                      </button>
                    </div>
                  </div>
                )}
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
                      <h2 class="sec-h">
                        Set {running().sets.length + (model().submitted ? 2 : 1)}
                      </h2>
                      <Show when={!draft().stopwatch.running && running().sets.at(-1)}>
                        {(last) => <RestTime since={last().loggedAt} />}
                      </Show>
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
                        <Show when={lastText()} fallback={<small aria-hidden="true">Change</small>}>
                          <small>{lastText()}</small>
                        </Show>
                      </Show>
                    </button>
                    <SetFields
                      unit={draft().input.exerciseId ? unitOf(draft().input.exerciseId) : null}
                      value={draft().input}
                      entryKey={running().sets.length}
                      exerciseId={draft().input.exerciseId}
                      amountInvalid={amountInvalid()}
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
                          startRef={(element) => {
                            startButton = element;
                          }}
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
              <SavedSets
                sets={savedSets()}
                exerciseName={exerciseName}
                onEdit={(setId) => setEditing(setId)}
              />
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
                <p>Discard this session and all its sets?</p>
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
        sessionId={open()?.session.id ?? null}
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

/** The time since the last set, for up to an hour. */
function RestTime(props: { since: string }) {
  const [now, setNow] = createSignal(Date.now());

  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  });

  const rest = () => now() - Date.parse(props.since);

  return (
    <Show when={rest() < 3600000}>
      <span class="rest num">Rest {restText(rest())}</span>
    </Show>
  );
}

/** A session left open for too long: finish it at its last set or discard it. */
function StaleNotice(props: { running: OpenSession; unsavedText: string; canSaveEntry: boolean }) {
  return (
    <article class="due">
      <span class="kicker">Session not finished</span>
      <h2>
        Started {longDay(localDate(props.running.session.startedAt))},{" "}
        {clockTime(props.running.session.startedAt)}
      </h2>
      <p class="note">
        {props.running.sets.length
          ? `Finish it at its last set (${clockTime(props.running.sets.at(-1)!.loggedAt)}), or discard its ${props.running.sets.length === 1 ? "set" : `${props.running.sets.length} sets`}.`
          : props.unsavedText
            ? "It has no saved sets."
            : "It has no sets. Discard it to start a new one."}
      </p>
      <Show when={props.unsavedText}>
        <p class="note">
          The set you were entering ({props.unsavedText}) was not saved.{" "}
          {props.canSaveEntry
            ? `Save it and finish keeps it, at ${clockTime(props.running.sets.at(-1)?.loggedAt ?? props.running.session.startedAt)}${props.running.sets.length ? "; Finish at last set discards it" : ""}.`
            : props.running.sets.length
              ? "It is incomplete; Finish at last set discards it."
              : "It is incomplete and cannot be saved."}
        </p>
      </Show>
    </article>
  );
}

/** Saved sets, newest first; the older ones fold into "Earlier sets". */
function SavedSets(props: {
  sets: { set: TrainingSet; number: number }[];
  exerciseName: (exerciseId: string) => string;
  onEdit: (setId: string) => void;
}) {
  const SetRows = (rows: { rows: { set: TrainingSet; number: number }[] }) => (
    <div class="list">
      <For each={rows.rows}>
        {(row) => (
          <button type="button" class="ex-row" onClick={() => props.onEdit(row.set.id)}>
            <b>
              {row.number}. {props.exerciseName(row.set.exerciseId)}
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

  return (
    <section>
      <h2 class="sec-h">Saved sets</h2>
      <SetRows rows={props.sets.slice(0, recentSets)} />
      <Show when={props.sets.length > recentSets}>
        <details class="fold">
          <summary>Earlier sets ({props.sets.length - recentSets})</summary>
          <SetRows rows={props.sets.slice(recentSets)} />
        </details>
      </Show>
    </section>
  );
}
