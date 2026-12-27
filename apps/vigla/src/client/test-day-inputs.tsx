import { For, Show, useContext } from "solid-js";
import { useWakeLock } from "./wake-lock.ts";
import { ViglaContext } from "./context.ts";
import { dateText, formatValue } from "./format.ts";
import { clockText } from "./stopwatch.ts";
import type { Draft, Message } from "./test-day-model.ts";

type Dispatch = (message: Message) => void;

const ringLength = 2 * Math.PI * 110;

/** A score goal's rubric: each criterion scores 0 (no), 1 (partly) or 2 (yes), and the total. */
export function RubricInput(props: {
  criteria: readonly string[];
  scores: Draft["rubric"] | undefined;
  dispatch: Dispatch;
}) {
  return (
    <div class="rub">
      <For each={props.criteria}>
        {(criterion, index) => (
          <div class="q">
            <span>{criterion}</span>
            <div class="o3" role="group" aria-label={criterion}>
              <For each={["no", "partly", "yes"] as const}>
                {(label, score) => (
                  <button
                    type="button"
                    aria-pressed={props.scores?.[index()] === score() ? "true" : "false"}
                    aria-label={`${criterion}: ${score()} ${label}`}
                    onClick={() =>
                      props.dispatch({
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
          {props.scores?.every((score) => score !== null)
            ? props.scores!.reduce<number>((sum, score) => sum + (score ?? 0), 0)
            : "–"}{" "}
          <small>/ {props.criteria.length * 2}</small>
        </b>
      </div>
    </div>
  );
}

/** A duration goal's result: the stopwatch with its target ring, or a typed time. */
export function DurationInput(props: {
  draft: Draft | null;
  elapsed: number;
  target: number | null;
  dispatch: Dispatch;
}) {
  useWakeLock(() => !!props.draft?.stopwatch.running);

  return (
    <>
      <div class="seg" role="group" aria-label="Result from">
        <button
          type="button"
          aria-pressed={props.draft?.source === "stopwatch" ? "true" : "false"}
          onClick={() => props.dispatch({ kind: "source", source: "stopwatch", now: Date.now() })}
        >
          Use stopwatch
        </button>
        <button
          type="button"
          aria-pressed={props.draft?.source === "manual" ? "true" : "false"}
          onClick={() => props.dispatch({ kind: "source", source: "manual", now: Date.now() })}
        >
          Enter time
        </button>
      </div>
      <Show
        when={props.draft?.source === "stopwatch"}
        fallback={
          <label>
            Result in seconds
            <input
              inputmode="decimal"
              class="num"
              value={props.draft?.valueText ?? ""}
              onInput={(event) =>
                props.dispatch({ kind: "value-input", text: event.currentTarget.value })
              }
            />
          </label>
        }
      >
        <div class="ringwatch">
          <svg viewBox="0 0 240 240" aria-hidden="true">
            <circle cx="120" cy="120" r="110" fill="none" stroke="var(--line)" stroke-width="8" />
            <circle
              cx="120"
              cy="120"
              r="110"
              fill="none"
              stroke="currentColor"
              stroke-width="8"
              stroke-linecap="round"
              stroke-dasharray={`${ringLength * Math.min(1, props.elapsed / 1000 / Math.max(1, props.target ?? 60))} ${ringLength}`}
            />
          </svg>
          <div class="t">
            <b role="timer" aria-label="Stopwatch">
              {clockText(props.elapsed)}
            </b>
            <small>
              {props.target === null
                ? "the stopwatch time is the result"
                : `full ring = target ${formatValue(props.target!)} s`}
            </small>
          </div>
        </div>
        <div class="row center">
          <button
            type="button"
            class="wide"
            onClick={() => props.dispatch({ kind: "stopwatch-toggle", now: Date.now() })}
          >
            {props.draft?.stopwatch.running ? "Stop" : props.elapsed ? "Resume" : "Start"}
          </button>
        </div>
        {/* Reset only while stopped and well apart from Stop, so a hurried tap cannot hit it. */}
        <Show when={!props.draft?.stopwatch.running && props.elapsed}>
          <div class="row center">
            <button
              type="button"
              class="plain compact"
              onClick={() => props.dispatch({ kind: "stopwatch-reset" })}
            >
              Reset stopwatch
            </button>
          </div>
        </Show>
      </Show>
    </>
  );
}

/** A reps goal's result: typed, or counted with +1 and −1. */
export function RepsInput(props: {
  draft: Draft | null;
  previous: { date: string; value: number } | null;
  dispatch: Dispatch;
}) {
  const vigla = useContext(ViglaContext);

  return (
    <>
      <div class="counter">
        <input
          class="num"
          inputmode="numeric"
          aria-label="Reps"
          placeholder="–"
          value={props.draft?.repsText ?? ""}
          onInput={(event) =>
            props.dispatch({ kind: "reps-input", text: event.currentTarget.value })
          }
        />
        <small>
          reps
          {props.previous
            ? ` · last result ${dateText(props.previous!.date, vigla.today())}: ${formatValue(props.previous!.value)}`
            : ""}
        </small>
      </div>
      <button type="button" class="tap" onClick={() => props.dispatch({ kind: "rep", delta: 1 })}>
        +1 rep
      </button>
      <div class="row center">
        <button
          type="button"
          class="ghost"
          aria-label="Minus one rep"
          onClick={() => props.dispatch({ kind: "rep", delta: -1 })}
        >
          −1
        </button>
        <button type="button" class="ghost" onClick={() => props.dispatch({ kind: "rep-reset" })}>
          Reset
        </button>
      </div>
    </>
  );
}
