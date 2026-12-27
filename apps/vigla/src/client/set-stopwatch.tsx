import { createEffect, createSignal, Show } from "solid-js";
import { clockText, leadInLeft, stopwatchMs, type Stopwatch } from "./stopwatch.ts";
import { useWakeLock } from "./wake-lock.ts";

/**
 * An optional stopwatch for a timed set. Stopping it fills the seconds unless they
 * were typed; a typed value wins, as on test days. Start first counts down, so there
 * is time to get into position; the screen stays on until Stop.
 */
export function SetStopwatch(props: {
  stopwatch: Stopwatch;
  amountTyped: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onReset: () => void;
  /** Lets the screen go to Start for the next set. */
  startRef?: (element: HTMLButtonElement) => void;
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

  useWakeLock(() => props.stopwatch.running);

  const leadIn = () => leadInLeft(props.stopwatch, now());
  const elapsed = () => stopwatchMs(props.stopwatch, now());

  return (
    <div class="set-watch">
      <div class="row">
        <b class="num grow" role="timer" aria-label="Set stopwatch">
          {leadIn() ? `Starts in ${Math.ceil(leadIn() / 1000)}` : clockText(elapsed())}
        </b>
        <button
          type="button"
          class="compact"
          ref={(element) => props.startRef?.(element)}
          disabled={props.disabled}
          onClick={() => props.onToggle()}
        >
          {leadIn()
            ? "Start now"
            : props.stopwatch.running
              ? "Stop"
              : elapsed()
                ? "Resume"
                : "Start"}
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
