import * as v from "valibot";
import { finiteNumberSchema } from "@repo/shared/validation";

/**
 * A stopwatch that survives a reload: it stores when it started, not a running
 * count, so it keeps running while the app is closed. Used by test-day durations and
 * by timed sets in a live session.
 */
export type Stopwatch = {
  running: boolean;
  since: number;
  accumulatedMs: number;
};

export const stopwatchSchema = v.object({
  running: v.boolean(),
  since: finiteNumberSchema,
  accumulatedMs: v.pipe(finiteNumberSchema, v.minValue(0)),
});

export const idleStopwatch: Stopwatch = {
  running: false,
  since: 0,
  accumulatedMs: 0,
};

export function stopwatchMs(stopwatch: Stopwatch, now: number) {
  return stopwatch.accumulatedMs + (stopwatch.running ? Math.max(0, now - stopwatch.since) : 0);
}

/** Stop the stopwatch, keeping the time it shows. */
export const stopStopwatch = (stopwatch: Stopwatch, now: number): Stopwatch => ({
  running: false,
  since: 0,
  accumulatedMs: stopwatchMs(stopwatch, now),
});

/** Start a stopped stopwatch, or stop a running one. */
export const toggleStopwatch = (stopwatch: Stopwatch, now: number): Stopwatch =>
  stopwatch.running ? stopStopwatch(stopwatch, now) : { ...stopwatch, running: true, since: now };

/** Time to get into position between tapping Start and the first counted second. */
export const leadInMs = 5000;

/** Start from zero after the lead-in; the start lies in the future until then. */
export const startWithLeadIn = (now: number): Stopwatch => ({
  running: true,
  since: now + leadInMs,
  accumulatedMs: 0,
});

/** What is left of the lead-in, 0 once the time counts. */
export const leadInLeft = (stopwatch: Stopwatch, now: number) =>
  stopwatch.running ? Math.min(leadInMs, Math.max(0, stopwatch.since - now)) : 0;

/** Seconds with one decimal, as recorded. */
export const secondsOf = (ms: number) => Math.round(ms / 100) / 10;

/** "01:05.3". */
export function clockText(ms: number) {
  const seconds = Math.floor(ms / 1000);

  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}.${Math.floor((ms % 1000) / 100)}`;
}
