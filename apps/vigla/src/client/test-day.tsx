import { createMemo, createSignal, For, onSettled, Show, useContext } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import {
  countedTestDays,
  lastResultBefore,
  openTestDay,
  presetBodyPart,
  resultChange,
  trackName,
  type Projection,
  type TestDay,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { appendErrorText } from "./save-model.ts";
import { Screen, Sheet } from "./chrome.tsx";
import { ChangeText } from "./change.tsx";
import { DiscardTestDay } from "./today.tsx";
import { dateText, formatValue, longDay, unitText, valueText } from "./format.ts";
import { draftStorage } from "./drafts.ts";
import { clockText } from "./stopwatch.ts";
import {
  init,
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
const ringLength = 2 * Math.PI * 110;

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
  // Read the props during setup: a prop getter creates a memo, which onSettled forbids.
  const opening = { dayId: props.dayId, openTrackId: props.openTrackId };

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

  const clock = () => clockText(elapsed());

  const target = () => {
    const context = step();

    const goal = [...vigla.projection().goals.values()].find(
      (entry) => entry.trackId === context?.trackId && entry.status.kind === "active",
    );

    return goal?.target ?? null;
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
                  <div class="rub">
                    <For each={track()!.rubric ?? []}>
                      {(criterion, index) => (
                        <div class="q">
                          <span>{criterion}</span>
                          <div class="o3" role="group" aria-label={criterion}>
                            <For each={["no", "partly", "yes"] as const}>
                              {(label, score) => (
                                <button
                                  type="button"
                                  aria-pressed={
                                    draft()?.rubric[index()] === score() ? "true" : "false"
                                  }
                                  aria-label={`${criterion}: ${score()} ${label}`}
                                  onClick={() =>
                                    dispatch({
                                      kind: "rubric",
                                      criterion: index(),
                                      score: score() === 0 ? 0 : score() === 1 ? 1 : 2,
                                    })
                                  }
                                >
                                  {score()}
                                  <small>{label}</small>
                                </button>
                              )}
                            </For>
                          </div>
                        </div>
                      )}
                    </For>
                    <div class="total">
                      <span>Total</span>
                      <b class="num">
                        {draft()?.rubric.every((score) => score !== null)
                          ? draft()!.rubric.reduce<number>((sum, score) => sum + (score ?? 0), 0)
                          : "–"}{" "}
                        <small>/ {(track()!.rubric?.length ?? 0) * 2}</small>
                      </b>
                    </div>
                  </div>
                </Show>
                <Show when={track()!.kind === "duration"}>
                  <div class="seg" role="group" aria-label="Result from">
                    <button
                      type="button"
                      aria-pressed={draft()?.source === "stopwatch" ? "true" : "false"}
                      onClick={() =>
                        dispatch({ kind: "source", source: "stopwatch", now: Date.now() })
                      }
                    >
                      Use stopwatch
                    </button>
                    <button
                      type="button"
                      aria-pressed={draft()?.source === "manual" ? "true" : "false"}
                      onClick={() =>
                        dispatch({ kind: "source", source: "manual", now: Date.now() })
                      }
                    >
                      Enter time
                    </button>
                  </div>
                  <Show
                    when={draft()?.source === "stopwatch"}
                    fallback={
                      <label>
                        Result in seconds
                        <input
                          inputmode="decimal"
                          class="num"
                          value={draft()?.valueText ?? ""}
                          onInput={(event) =>
                            dispatch({ kind: "value-input", text: event.currentTarget.value })
                          }
                        />
                      </label>
                    }
                  >
                    <div class="ringwatch">
                      <svg viewBox="0 0 240 240" aria-hidden="true">
                        <circle
                          cx="120"
                          cy="120"
                          r="110"
                          fill="none"
                          stroke="var(--line)"
                          stroke-width="8"
                        />
                        <circle
                          cx="120"
                          cy="120"
                          r="110"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="8"
                          stroke-linecap="round"
                          stroke-dasharray={`${ringLength * Math.min(1, elapsed() / 1000 / Math.max(1, target() ?? 60))} ${ringLength}`}
                        />
                      </svg>
                      <div class="t">
                        <b role="timer" aria-label="Stopwatch">
                          {clock()}
                        </b>
                        <small>
                          {target() === null
                            ? "the stopwatch time is the result"
                            : `full ring = target ${formatValue(target()!)} s`}
                        </small>
                      </div>
                    </div>
                    <div class="row center">
                      <button
                        type="button"
                        class="wide"
                        onClick={() => dispatch({ kind: "stopwatch-toggle", now: Date.now() })}
                      >
                        {draft()?.stopwatch.running ? "Stop" : elapsed() ? "Resume" : "Start"}
                      </button>
                    </div>
                    {/* Reset only while stopped and well apart from Stop, so a hurried tap cannot hit it. */}
                    <Show when={!draft()?.stopwatch.running && elapsed()}>
                      <div class="row center">
                        <button
                          type="button"
                          class="plain compact"
                          onClick={() => dispatch({ kind: "stopwatch-reset" })}
                        >
                          Reset stopwatch
                        </button>
                      </div>
                    </Show>
                  </Show>
                </Show>
                <Show when={track()!.kind === "reps"}>
                  <div class="counter">
                    <input
                      class="num"
                      inputmode="numeric"
                      aria-label="Reps"
                      placeholder="–"
                      value={draft()?.repsText ?? ""}
                      onInput={(event) =>
                        dispatch({ kind: "reps-input", text: event.currentTarget.value })
                      }
                    />
                    <small>
                      reps
                      {previous()
                        ? ` · last result ${dateText(previous()!.date, vigla.today())}: ${formatValue(previous()!.value)}`
                        : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    class="tap"
                    onClick={() => dispatch({ kind: "rep", delta: 1 })}
                  >
                    +1 rep
                  </button>
                  <div class="row center">
                    <button
                      type="button"
                      class="ghost"
                      aria-label="Minus one rep"
                      onClick={() => dispatch({ kind: "rep", delta: -1 })}
                    >
                      −1
                    </button>
                    <button
                      type="button"
                      class="ghost"
                      onClick={() => dispatch({ kind: "rep-reset" })}
                    >
                      Reset
                    </button>
                  </div>
                </Show>
              </Show>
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
            <Sheet
              open={value().phase.kind === "skip"}
              title={`Skip ${step() ? trackName(vigla.projection(), step()!.trackId).name : "test"}`}
              onClose={() => dispatch({ kind: "skip-cancel" })}
            >
              <Show when={step()?.entry?.kind === "result" && step()?.result}>
                {(result) => (
                  <p class="note">
                    Recorded: {valueText(result().value, track()?.unit ?? "")}. Skipping replaces
                    this result.
                  </p>
                )}
              </Show>
              <div class="chips">
                <For each={skipReasons}>
                  {(reason) => (
                    <button
                      type="button"
                      class="ghost chip-button"
                      onClick={() => dispatch({ kind: "skip-reason", text: reason })}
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
                    const phase = value().phase;

                    return phase.kind === "skip" ? phase.reason : "";
                  })()}
                  onInput={(event) =>
                    dispatch({ kind: "skip-reason", text: event.currentTarget.value })
                  }
                />
              </label>
              <Show when={value().error}>
                <p role="alert">{value().error}</p>
              </Show>
              <button
                type="button"
                disabled={!!value().pending}
                onClick={() => {
                  const context = step();

                  if (context) dispatch({ kind: "skip-confirm", context });
                }}
              >
                {step()?.entry?.kind === "result" ? "Replace result with skip" : "Skip this test"}
              </button>
              <button type="button" class="ghost" onClick={() => dispatch({ kind: "skip-cancel" })}>
                Cancel
              </button>
            </Sheet>
          </Show>
        </Screen>
      )}
    </Show>
  );
}

function Summary(props: {
  dayId: string;
  model: Model;
  dispatch: (message: Message) => void;
  headingRef: (element: HTMLElement) => void;
}) {
  const vigla = useContext(ViglaContext);

  const rows = createMemo(() => {
    const projection = vigla.projection();
    const day = projection.testDays.get(props.dayId);

    if (!day) return [];
    const counted = countedTestDays(projection);

    return props.model.trackIds.map((trackId, index) => {
      const entry = day.entries.get(trackId);
      const result = entry?.kind === "result" ? projection.results.get(entry.resultId) : undefined;
      const value = result && !result.voided ? result.value : null;

      return {
        trackId,
        label: `${index + 1}. ${trackName(projection, trackId).name}`,
        unit: projection.tracks.get(trackId)?.unit ?? "",
        value,
        skipped: entry?.kind === "skipped" ? entry.reason : null,
        // The same change as on Today and the goal pages: since the last recorded result.
        change: value === null ? null : resultChange(projection, trackId, day, value, counted),
      };
    });
  });

  const navigate = useNavigate();
  const day = () => vigla.projection().testDays.get(props.dayId);
  const open = () => rows().filter((row) => row.value === null && row.skipped === null).length;

  return (
    <>
      <section>
        <h1 class="summary-title" tabindex="-1" ref={(element) => props.headingRef(element)}>
          Test day, {day() ? dateText(day()!.date, vigla.today()) : ""}
        </h1>
        <small>
          {day()?.completed
            ? `Completed. ${open() ? `${open()} of ${rows().length} tests have no result.` : ""}`
            : open()
              ? `${open()} of ${rows().length} tests are still open. Record or skip them before completing.`
              : `All ${rows().length} tests recorded or skipped.`}{" "}
          Tap a test to change it. Change is since the last result.
        </small>
      </section>
      <table>
        <thead>
          <tr>
            <th scope="col">Test</th>
            <th scope="col" class="r">
              Today
            </th>
            <th scope="col" class="r">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={rows()}>
            {(row, index) => (
              <tr>
                <td>
                  <button
                    type="button"
                    class="plain row-link"
                    disabled={!!props.model.pending}
                    onClick={() => props.dispatch({ kind: "go-to", index: index() })}
                  >
                    {row.label}
                  </button>
                </td>
                <td class="r num">
                  <b>{row.value === null ? "—" : formatValue(row.value)}</b>
                  {row.value === null ? (
                    <>
                      <br />
                      <small>{row.skipped ? `skipped: ${row.skipped}` : "open"}</small>
                    </>
                  ) : (
                    ` ${unitText(row.unit, row.value)}`
                  )}
                </td>
                <td class="r num">
                  <Show when={row.change}>
                    {(change) => (
                      <ChangeText change={change()} today={vigla.today()} unit={row.unit} />
                    )}
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.model.error}>
        <p role="alert">{props.model.error}</p>
      </Show>
      <Show when={!day()?.completed && open() > 0}>
        <p class="note end-align" id="vigla-complete-reason">
          {open()} {open() === 1 ? "test is" : "tests are"} still open
        </p>
      </Show>
      <div class="foot">
        <button type="button" class="ghost" onClick={() => props.dispatch({ kind: "review" })}>
          Review
        </button>
        <Show
          when={!day()?.completed}
          fallback={
            <button
              type="button"
              disabled={!!props.model.pending}
              onClick={() => (vigla.canGoBack() ? history.back() : navigate("/vigla/"))}
            >
              Done
            </button>
          }
        >
          <button
            type="button"
            disabled={open() > 0 || !!props.model.pending}
            aria-describedby={open() > 0 ? "vigla-complete-reason" : undefined}
            onClick={() => props.dispatch({ kind: "complete" })}
          >
            Complete test day
          </button>
        </Show>
      </div>
      <Show when={day() && !day()!.completed}>
        <DiscardTestDay day={day()!} onDone={() => navigate("/vigla/")} />
      </Show>
    </>
  );
}
