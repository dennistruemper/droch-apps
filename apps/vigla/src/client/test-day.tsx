import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  untrack,
  useContext,
} from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import {
  lastResultBefore,
  openTestDay,
  presetBodyPart,
  trackName,
  type Projection,
  type TestDay,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { appendErrorText } from "./save-model.ts";
import { Screen, Sheet } from "./chrome.tsx";
import { dateText, longDay, valueText } from "./format.ts";
import { draftStorage } from "./drafts.ts";
import { DurationInput, RepsInput, RubricInput } from "./test-day-inputs.tsx";
import { Summary } from "./test-day-summary.tsx";
import {
  init,
  isStale,
  parseStoredDrafts,
  stopwatchMs,
  storedDrafts,
  update,
  type Message,
  type Model,
  type StepContext,
  type Transition,
} from "./test-day-model.ts";

const skipReasons = ["knee sore", "no bar available", "short on time", "ill"];

function contextsFor(projection: Projection, day: TestDay): StepContext[] {
  return day.plannedTrackIds.flatMap((trackId) => {
    const track = projection.tracks.get(trackId);

    if (!track) return [];
    const entry = day.entries.get(trackId) ?? null;

    return [
      {
        trackId,
        kind: track.kind,
        revision: track.revision,
        rubricSize: track.rubric?.length ?? 0,
        entry,
        result: entry?.kind === "result" ? (projection.results.get(entry.resultId) ?? null) : null,
      },
    ];
  });
}

/** The last recorded result for a track on an earlier counted test day. */
function previousResult(projection: Projection, day: TestDay, trackId: string) {
  const last = lastResultBefore(projection, trackId, day);

  return last ? { date: last.day.date, value: last.result.value } : null;
}

/**
 * The test day in progress, or with `?day=…&test=…` a given test of any test day,
 * completed ones included, to enter a result again that the server refused.
 */
export function TestDayScreen() {
  const vigla = useContext(ViglaContext);
  const [search] = useSearchParams<{ day?: string; test?: string }>();
  let pinned: string | null = null;

  // Keep the day this screen opened by ID: every append re-projects new objects, and
  // completing the day must not unmount the flow before it saves and navigates.
  const dayId = createMemo(() => {
    const projection = vigla.projection();
    const wanted = search.day;

    const exists = (id: string | null | undefined) =>
      !!id && !!projection.testDays.get(id) && !projection.testDays.get(id)!.discarded;

    if (!exists(pinned)) pinned = exists(wanted) ? wanted! : (openTestDay(projection)?.id ?? null);

    return pinned;
  });

  return (
    <Show
      when={dayId()}
      keyed
      fallback={
        <Screen title="Test day" back="/vigla/" full>
          <p>No test day is in progress.</p>
          <a href="/vigla/">Back to Today</a>
        </Screen>
      }
    >
      {(id) => (
        <TestFlow dayId={id} openTrackId={search.day === id ? (search.test ?? null) : null} />
      )}
    </Show>
  );
}

function TestFlow(props: { dayId: string; openTrackId: string | null }) {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const day = createMemo(() => vigla.projection().testDays.get(props.dayId) ?? null);

  const contexts = createMemo(() => {
    const current = day();

    return current ? contextsFor(vigla.projection(), current) : [];
  });

  const [model, setModel] = createSignal<Model | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const drafts = draftStorage(vigla.user.id, "test-day");
  let heading: HTMLElement | undefined;
  let current: Model | null = null;
  let disposed = false;
  // The flow opens once per day ID (the parent `Show` is keyed by it), so these props
  // are read once, during setup: a prop getter read inside onSettled would create a
  // memo there, which Solid forbids. A later `?test=` change does not reopen the flow.
  const opening = untrack(() => ({ dayId: props.dayId, openTrackId: props.openTrackId }));

  function dispatch(message: Message) {
    if (!current || disposed) return;
    apply(update(current, message));
  }

  /** Start at the top of a test or the summary, with its heading read out. */
  function focusHeading() {
    requestAnimationFrame(() => {
      if (disposed) return;
      window.scrollTo(0, 0);
      heading?.focus({ preventScroll: true });
    });
  }

  function apply(transition: Transition) {
    const before = current;
    current = transition.model;
    setModel(current);

    // Unsaved attempts stay on the device until the day is completed. The one slot
    // belongs to the day in progress: looking at a completed day never replaces it.
    if (current.phase.kind === "completed") drafts.write(null);
    else if (!day()?.completed) drafts.write(storedDrafts(current, contexts()));

    if (current.phase.kind === "completed") {
      vigla.toast("Test day completed");
      navigate("/vigla/");
    } else if (
      before &&
      (before.index !== current.index || before.phase.kind !== current.phase.kind) &&
      current.phase.kind !== "skip" &&
      before.phase.kind !== "skip"
    )
      focusHeading();

    for (const command of transition.commands)
      vigla
        .append(command.drafts)
        .then(() => dispatch({ kind: "appended", requestId: command.requestId }))
        .catch((error: unknown) =>
          dispatch({
            kind: "append-failed",
            requestId: command.requestId,
            error: appendErrorText(error),
          }),
        );
  }

  onSettled(() => {
    current = init(opening.dayId, contexts(), drafts.read(parseStoredDrafts), opening.openTrackId);
    setModel(current);
    // The first test, a resumed one or the summary is read out like every later step.
    focusHeading();
    const timer = setInterval(() => setNow(Date.now()), 100);

    return () => {
      disposed = true;
      clearInterval(timer);
    };
  });

  // A sync or another tab changed the log: untouched drafts follow it, edited ones
  // ask for Keep mine or Take theirs (see `isStale`).
  createEffect(contexts, (list) => dispatch({ kind: "refresh", contexts: list }), {
    defer: true,
  });

  const step = createMemo(() => {
    const value = model();

    return value
      ? (contexts().find((context) => context.trackId === value.trackIds[value.index]) ?? null)
      : null;
  });

  const draft = () => {
    const value = model();
    const context = step();

    return value && context ? (value.drafts.get(context.trackId) ?? null) : null;
  };

  const track = () => {
    const context = step();

    return context ? (vigla.projection().tracks.get(context.trackId) ?? null) : null;
  };

  const previous = () => {
    const context = step();
    const current = day();

    return context && current ? previousResult(vigla.projection(), current, context.trackId) : null;
  };

  const skipReason = () => {
    const entry = step()?.entry;

    return entry?.kind === "skipped" ? entry.reason : "";
  };

  const isLast = () => {
    const value = model();

    return !!value && value.index === value.trackIds.length - 1;
  };

  const elapsed = () => {
    const value = draft();

    return value ? stopwatchMs(value.stopwatch, now()) : 0;
  };

  const target = () => {
    const context = step();

    const goal = [...vigla.projection().goals.values()].find(
      (entry) => entry.trackId === context?.trackId && entry.status.kind === "active",
    );

    return goal?.target ?? null;
  };

  /** The result this step's edited draft would overwrite, changed since it was opened. */
  const changedElsewhere = () => {
    const context = step();
    const value = draft();

    return context?.result && value && isStale(value, context) ? context.result : null;
  };

  const save = () => {
    const context = step();

    if (context)
      dispatch({ kind: "save", context, resultId: crypto.randomUUID(), now: Date.now() });
  };

  return (
    <Show when={model()}>
      {(value) => (
        <Screen
          title={value().phase.kind === "summary" ? "Test day summary" : "Test day"}
          back="/vigla/"
          backHistory
          full
          ownHeading
        >
          <Show
            when={value().phase.kind !== "summary"}
            fallback={
              <Summary
                dayId={props.dayId}
                dispatch={dispatch}
                model={value()}
                headingRef={(element) => {
                  heading = element;
                }}
              />
            }
          >
            <div class="stack">
              <div class="row">
                <b class="grow">
                  Test {value().index + 1} of {value().trackIds.length}
                </b>
                <small>{day() ? longDay(day()!.date) : ""}</small>
              </div>
              <div class="steps" aria-hidden="true">
                <For each={value().trackIds}>
                  {(trackId, index) => {
                    const entry = () => day()?.entries.get(trackId);

                    return (
                      <i
                        class={{
                          done: entry()?.kind === "result",
                          skip: entry()?.kind === "skipped",
                          cur: index() === value().index,
                        }}
                      />
                    );
                  }}
                </For>
              </div>
            </div>
            <Show when={step() && track()}>
              <section>
                <Show when={presetBodyPart(step()!.trackId)}>
                  {(part) => (
                    <span class="eyebrow">{part() === "lower" ? "Lower body" : "Upper body"}</span>
                  )}
                </Show>
                <h1
                  class="test-name"
                  tabindex="-1"
                  ref={(element) => {
                    heading = element;
                  }}
                >
                  {trackName(vigla.projection(), step()!.trackId).name}
                </h1>
                <small>
                  {previous()
                    ? `Last result ${dateText(previous()!.date, vigla.today())}: ${valueText(previous()!.value, track()!.unit)} · `
                    : "First test · "}
                  {target() === null
                    ? "no target"
                    : `target ${valueText(target()!, track()!.unit)}`}
                </small>
              </section>
              <details class="fold">
                <summary>How it is tested</summary>
                <div>{track()!.protocol}</div>
              </details>
              <Show
                when={!(step()!.entry?.kind === "skipped" && !draft()?.recording)}
                fallback={
                  <article>
                    <b>Skipped:</b> {skipReason()}
                    <br />
                    <button
                      type="button"
                      class="plain"
                      onClick={() => dispatch({ kind: "record-instead" })}
                    >
                      Record a result instead
                    </button>
                  </article>
                }
              >
                <Show when={track()!.kind === "score"}>
                  <RubricInput
                    criteria={track()!.rubric ?? []}
                    scores={draft()?.rubric}
                    dispatch={dispatch}
                  />
                </Show>
                <Show when={track()!.kind === "duration"}>
                  <DurationInput
                    draft={draft()}
                    elapsed={elapsed()}
                    target={target()}
                    dispatch={dispatch}
                  />
                </Show>
                <Show when={track()!.kind === "reps"}>
                  <RepsInput draft={draft()} previous={previous()} dispatch={dispatch} />
                </Show>
              </Show>
            </Show>
            <Show when={changedElsewhere()}>
              {(theirs) => (
                <div class="stack confirm" role="alert">
                  <p>
                    This result changed on another device since you opened it; it is now{" "}
                    {valueText(theirs().value, track()?.unit ?? "")}. Keep your entry or take theirs
                    before saving.
                  </p>
                  <div class="row">
                    <button
                      type="button"
                      class="grow"
                      onClick={() => {
                        const context = step();

                        if (context) dispatch({ kind: "keep-mine", context });
                      }}
                    >
                      Keep mine
                    </button>
                    <button
                      type="button"
                      class="ghost grow"
                      onClick={() => {
                        const context = step();

                        if (context) dispatch({ kind: "take-theirs", context });
                      }}
                    >
                      Take theirs
                    </button>
                  </div>
                </div>
              )}
            </Show>
            <Show when={value().error}>
              <p role="alert">{value().error}</p>
            </Show>
            <Show
              when={value().returnTo === "summary"}
              fallback={
                <div class="foot">
                  <button
                    type="button"
                    class="ghost"
                    disabled={!!value().pending}
                    onClick={() => dispatch({ kind: "skip-open" })}
                  >
                    Skip…
                  </button>
                  <button type="button" disabled={!!value().pending} onClick={save}>
                    {isLast() ? "Finish" : "Save & next"}
                  </button>
                </div>
              }
            >
              {/* Opened from the summary: back there, saved or not. */}
              <Show when={!step()?.entry}>
                <button
                  type="button"
                  class="ghost"
                  disabled={!!value().pending}
                  onClick={() => dispatch({ kind: "skip-open" })}
                >
                  Skip…
                </button>
              </Show>
              <div class="foot">
                <button
                  type="button"
                  class="ghost"
                  disabled={!!value().pending}
                  onClick={() => {
                    const context = step();

                    if (context) dispatch({ kind: "back-to-summary", context });
                  }}
                >
                  Cancel
                </button>
                <button type="button" disabled={!!value().pending} onClick={save}>
                  Save & back to summary
                </button>
              </div>
            </Show>
            <SkipSheet
              model={value()}
              step={step()}
              unit={track()?.unit ?? ""}
              dispatch={dispatch}
            />
          </Show>
        </Screen>
      )}
    </Show>
  );
}

/** Skip the current test with a reason; a recorded result is replaced. */
function SkipSheet(props: {
  model: Model;
  step: StepContext | null;
  unit: string;
  dispatch: (message: Message) => void;
}) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.model.phase.kind === "skip"}
      title={`Skip ${props.step ? trackName(vigla.projection(), props.step!.trackId).name : "test"}`}
      onClose={() => props.dispatch({ kind: "skip-cancel" })}
    >
      <Show when={props.step?.entry?.kind === "result" && props.step?.result}>
        {(result) => (
          <p class="note">
            Recorded: {valueText(result().value, props.unit)}. Skipping replaces this result.
          </p>
        )}
      </Show>
      <div class="chips">
        <For each={skipReasons}>
          {(reason) => (
            <button
              type="button"
              class="ghost chip-button"
              onClick={() => props.dispatch({ kind: "skip-reason", text: reason })}
            >
              {reason}
            </button>
          )}
        </For>
      </div>
      <label>
        Reason
        <input
          placeholder="Required"
          maxlength={200}
          value={(() => {
            const phase = props.model.phase;

            return phase.kind === "skip" ? phase.reason : "";
          })()}
          onInput={(event) =>
            props.dispatch({ kind: "skip-reason", text: event.currentTarget.value })
          }
        />
      </label>
      <Show when={props.model.error}>
        <p role="alert">{props.model.error}</p>
      </Show>
      <button
        type="button"
        disabled={!!props.model.pending}
        onClick={() => {
          const context = props.step;

          if (context) props.dispatch({ kind: "skip-confirm", context });
        }}
      >
        {props.step?.entry?.kind === "result" ? "Replace result with skip" : "Skip this test"}
      </button>
      <button type="button" class="ghost" onClick={() => props.dispatch({ kind: "skip-cancel" })}>
        Cancel
      </button>
    </Sheet>
  );
}
