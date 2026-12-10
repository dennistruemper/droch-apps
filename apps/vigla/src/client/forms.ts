import {
  activeGoals,
  cadenceAnchor,
  cadenceWeeks,
  testDayStart,
  limits,
  localIso,
  type Schedule,
  type Contribution,
  type EventDraft,
  type Goal,
  type Projection,
  type Result,
  type Track,
} from "../domain/index.ts";
import { monthDay } from "./format.ts";

export type SetRow = {
  key: string;
  exerciseId: string;
  unit: "reps" | "seconds";
  amount: string;
  load: string;
  rpe: string;
  note: string;
};

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const parseNumber = (text: string) => Number(text.trim().replace(",", ".").replace("−", "-"));

/**
 * Events for one logged session. The duration is encoded as the time between
 * the start and finish events, which both carry domain time.
 */
export function sessionEvents(
  input: { date: string; minutes: string; rows: readonly SetRow[] },
  ids: { sessionId: string; setIds: readonly string[] },
  clock: { time: string; offsetMinutes: number },
): Checked<EventDraft[]> {
  const minutes = Number(input.minutes);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "Choose a date." };

  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)
    return { ok: false, error: "Enter the session length in whole minutes (1–600)." };

  if (!input.rows.length) return { ok: false, error: "Add at least one set." };
  const start = Date.parse(`${input.date}T${clock.time}Z`) - clock.offsetMinutes * 60000;
  const sets: EventDraft[] = [];

  for (const [index, row] of input.rows.entries()) {
    const label = `Set ${index + 1}`;
    const amount = parseNumber(row.amount);

    if (!row.exerciseId) return { ok: false, error: `${label}: choose an exercise.` };

    const maximum = row.unit === "reps" ? limits.reps : limits.seconds;

    if (!row.amount.trim() || !Number.isFinite(amount) || amount < 0 || amount > maximum)
      return {
        ok: false,
        error: `${label}: enter ${row.unit === "reps" ? "reps" : "seconds"} from 0 to ${maximum}.`,
      };

    if (row.unit === "reps" && !Number.isInteger(amount))
      return { ok: false, error: `${label}: reps are whole numbers.` };
    const load = row.load.trim() ? parseNumber(row.load) : null;

    if (load !== null && (!Number.isFinite(load) || Math.abs(load) > limits.loadKg))
      return {
        ok: false,
        error: `${label}: extra load is up to ${limits.loadKg} kg, negative for assistance.`,
      };
    const rpe = row.rpe ? Number(row.rpe) : null;

    if (rpe !== null && (!Number.isInteger(rpe) || rpe < limits.rpe.min || rpe > limits.rpe.max))
      return { ok: false, error: `${label}: RPE is ${limits.rpe.min} to ${limits.rpe.max}.` };
    const note = row.note.trim();

    if (note.length > limits.note)
      return { ok: false, error: `${label}: keep the note to ${limits.note} characters.` };

    sets.push({
      type: "training.set-logged",
      payload: {
        setId: ids.setIds[index]!,
        sessionId: ids.sessionId,
        exerciseId: row.exerciseId,
        ...(row.unit === "reps" ? { reps: amount } : { seconds: Math.round(amount * 10) / 10 }),
        ...(load === null ? {} : { loadKg: load }),
        ...(rpe === null ? {} : { rpe }),
        ...(note ? { note } : {}),
      },
      occurredAt: localIso(start, clock.offsetMinutes),
    });
  }

  return {
    ok: true,
    value: [
      {
        type: "training.session-started",
        payload: { sessionId: ids.sessionId },
        occurredAt: localIso(start, clock.offsetMinutes),
      },
      ...sets,
      {
        type: "training.session-finished",
        payload: { sessionId: ids.sessionId },
        occurredAt: localIso(start + minutes * 60000, clock.offsetMinutes),
      },
    ],
  };
}

/** Set a new goal or change the active one; only changed fields become events. */
export function goalEvents(
  input: { trackId: string; target: string; targetDate: string; baselineResultId: string },
  active: Goal | null,
  goalId: string,
  track: Pick<Track, "kind" | "rubric"> | null = null,
): Checked<EventDraft[]> {
  const target = parseNumber(input.target);
  const scoreMax = track?.kind === "score" && track.rubric?.length ? track.rubric.length * 2 : null;

  if (scoreMax !== null) {
    if (!Number.isInteger(target) || target < 1 || target > scoreMax)
      return { ok: false, error: `Choose a target from 1 to ${scoreMax} points.` };
  } else if (
    !input.target.trim() ||
    !Number.isFinite(target) ||
    target < 0 ||
    target > limits.resultValue
  )
    return { ok: false, error: `Enter a target from 0 to ${limits.resultValue}.` };
  const targetDate = input.targetDate || null;
  const baselineResultId = input.baselineResultId || null;

  if (!active)
    return {
      ok: true,
      value: [
        {
          type: "goal.set",
          payload: {
            goalId,
            trackId: input.trackId,
            target,
            ...(targetDate ? { targetDate } : {}),
            ...(baselineResultId ? { baselineResultId } : {}),
          },
        },
      ],
    };

  const changes = {
    ...(active.target === target ? {} : { target }),
    ...(active.targetDate === targetDate ? {} : { targetDate }),
    ...(active.baselineResultId === baselineResultId ? {} : { baselineResultId }),
  };

  return {
    ok: true,
    value: Object.keys(changes).length
      ? [{ type: "goal.target-changed", payload: { goalId: active.id, ...changes } }]
      : [],
  };
}

/** Define or edit an exercise and its contributions; last edit wins per pair. */
export function exerciseEvents(
  projection: Projection,
  input: {
    exerciseId: string;
    name: string;
    contributions: ReadonlyMap<string, Contribution | null>;
  },
): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const existing = projection.exercises.get(input.exerciseId);
  const events: EventDraft[] = [];

  if (!existing)
    events.push({ type: "exercise.defined", payload: { exerciseId: input.exerciseId, name } });
  else if (existing.name !== name)
    events.push({ type: "exercise.renamed", payload: { exerciseId: input.exerciseId, name } });

  for (const [trackId, weight] of input.contributions) {
    const current = existing?.contributions.get(trackId) ?? null;

    if (weight === current) continue;

    events.push(
      weight
        ? {
            type: "exercise.contribution-set",
            payload: { exerciseId: input.exerciseId, trackId, weight },
          }
        : {
            type: "exercise.contribution-removed",
            payload: { exerciseId: input.exerciseId, trackId },
          },
    );
  }

  return { ok: true, value: events };
}

/** Correct a recorded result: rubric scores for score tracks, otherwise a number. */
export function correctionEvents(
  track: Pick<Track, "kind" | "rubric">,
  result: Pick<Result, "id">,
  input: { value: string; scores: readonly number[] },
): Checked<EventDraft[]> {
  if (track.kind === "score") {
    const scores = input.scores.flatMap((score): (0 | 1 | 2)[] =>
      score === 0 || score === 1 || score === 2 ? [score] : [],
    );

    if (scores.length !== input.scores.length || scores.length !== (track.rubric?.length ?? 0))
      return { ok: false, error: "Score every criterion." };

    return {
      ok: true,
      value: [
        {
          type: "test.result-corrected",
          payload: {
            resultId: result.id,
            value: scores.reduce<number>((sum, score) => sum + score, 0),
            rubricScores: scores,
          },
        },
      ],
    };
  }

  const value = parseNumber(input.value);
  const reps = track.kind === "reps";
  const maximum = reps ? limits.resultValue : limits.seconds;

  if (
    !input.value.trim() ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > maximum ||
    (reps && !Number.isInteger(value))
  )
    return {
      ok: false,
      error: reps
        ? `Enter whole reps from 0 to ${maximum}.`
        : `Enter seconds from 0 to ${maximum}.`,
    };

  return {
    ok: true,
    value: [
      {
        type: "test.result-corrected",
        payload: { resultId: result.id, value: Math.round(value * 10) / 10 },
      },
    ],
  };
}

/** Void a result with an optional reason. */
export function voidResultEvents(
  result: Pick<Result, "id">,
  reason: string,
): Checked<EventDraft[]> {
  const text = reason.trim();

  if (text.length > limits.reason)
    return { ok: false, error: `Keep the reason to ${limits.reason} characters.` };

  return {
    ok: true,
    value: [
      {
        type: "test.result-voided",
        payload: { resultId: result.id, ...(text ? { reason: text } : {}) },
      },
    ],
  };
}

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

  if (!plannedTrackIds.length) return { ok: false, error: "Set a goal first." };

  return {
    ok: true,
    value: [{ type: "test.day-started", payload: { testDayId, plannedTrackIds } }],
  };
}
