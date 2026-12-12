import {
  activeGoals,
  cadenceAnchor,
  cadenceWeeks,
  testDayStart,
  type Schedule,
  type EventDraft,
  type Projection,
} from "../domain/index.ts";
import { monthDay } from "./format.ts";
import type { Checked } from "./form-check.ts";

/**
 * Change the test cadence from this week on. Nothing changes when the cadence is the
 * one already in effect; earlier weeks keep their grid (see `cadenceAnchor`).
 */
export function cadenceEvents(
  current: Schedule,
  everyWeeks: string,
  today: string,
): Checked<EventDraft[]> {
  const value = Number(everyWeeks);

  if (!Number.isInteger(value) || value < cadenceWeeks.min || value > cadenceWeeks.max)
    return {
      ok: false,
      error: `Choose every ${cadenceWeeks.min} to ${cadenceWeeks.max} weeks.`,
    };

  if (value === current.everyWeeks) return { ok: true, value: [] };

  return {
    ok: true,
    value: [
      {
        type: "schedule.test-cadence-set",
        payload: { everyWeeks: value, anchorWeek: cadenceAnchor(current, value, today) },
      },
    ],
  };
}

/**
 * Start a test day of every active goal. Re-checked against the current projection at
 * submit time: never while one is open, and never before a due week (no early tests).
 */
export function testDayStartEvents(
  projection: Projection,
  today: string,
  testDayId: string,
): Checked<EventDraft[]> {
  const start = testDayStart(projection, today);

  if (!start.ok)
    return {
      ok: false,
      error:
        start.reason === "open"
          ? "A test day is already in progress."
          : `The next test week starts the week of ${monthDay(start.nextWeek)}.`,
    };

  const plannedTrackIds = activeGoals(projection).map((goal) => goal.track.id);

  if (!plannedTrackIds.length) return { ok: false, error: "Set a target first." };

  return {
    ok: true,
    value: [{ type: "test.day-started", payload: { testDayId, plannedTrackIds } }],
  };
}

/**
 * Abandon a test day that is not completed. It frees its week for a new test day, and
 * its results count for nothing.
 */
export function testDayDiscardEvents(
  projection: Projection,
  testDayId: string,
): Checked<EventDraft[]> {
  const day = projection.testDays.get(testDayId);

  if (!day || day.discarded) return { ok: false, error: "This test day is already discarded." };

  if (day.completed) return { ok: false, error: "A completed test day cannot be discarded." };

  return { ok: true, value: [{ type: "test.day-discarded", payload: { testDayId } }] };
}
