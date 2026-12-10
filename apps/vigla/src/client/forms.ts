import {
  activeGoals,
  cadenceAnchor,
  cadenceWeeks,
  testDayStart,
  equipmentKinds,
  limits,
  localIso,
  trackKinds,
  weightedEquipmentKinds,
  type EquipmentKind,
  type TrackKind,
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

/**
 * Normalise an equipment requirement: drop repeated kinds inside a group and repeated
 * groups. Empty groups are an input error, so the user sees which one to fill.
 */
function equipmentRequirement(
  groups: readonly (readonly EquipmentKind[])[],
): Checked<EquipmentKind[][]> {
  const seen = new Set<string>();
  const result: EquipmentKind[][] = [];

  for (const [index, group] of groups.entries()) {
    const kinds = equipmentKinds.filter((kind) => group.includes(kind));

    if (!kinds.length)
      return {
        ok: false,
        error: `Equipment ${index + 1}: choose at least one item, or remove it.`,
      };
    const key = kinds.join(",");

    if (!seen.has(key)) result.push(kinds);
    seen.add(key);
  }

  return { ok: true, value: result };
}

const sameRequirement = (
  a: readonly (readonly EquipmentKind[])[],
  b: readonly (readonly EquipmentKind[])[],
) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Define or edit an exercise, its goal links and the equipment it needs. Every
 * exercise pays onto at least one goal; links resolve by last edit per pair.
 */
export function exerciseEvents(
  projection: Projection,
  input: {
    exerciseId: string;
    name: string;
    contributions: ReadonlyMap<string, Contribution | null>;
    equipment: readonly (readonly EquipmentKind[])[];
  },
): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const existing = projection.exercises.get(input.exerciseId);
  const linked = new Map(existing?.contributions ?? []);

  for (const [trackId, weight] of input.contributions)
    if (weight) linked.set(trackId, weight);
    else linked.delete(trackId);

  if (![...linked.keys()].some((trackId) => projection.tracks.has(trackId)))
    return { ok: false, error: "Link at least one goal, as full or half." };
  const equipment = equipmentRequirement(input.equipment);

  if (!equipment.ok) return equipment;
  const events: EventDraft[] = [];

  if (!existing)
    events.push({
      type: "exercise.defined",
      payload: { exerciseId: input.exerciseId, name, equipment: equipment.value },
    });
  else {
    if (existing.name !== name)
      events.push({ type: "exercise.renamed", payload: { exerciseId: input.exerciseId, name } });

    if (!sameRequirement(existing.equipment, equipment.value))
      events.push({
        type: "exercise.equipment-set",
        payload: { exerciseId: input.exerciseId, equipment: equipment.value },
      });
  }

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

/** The unit each kind of custom goal is measured in. */
export const trackUnits: Readonly<Record<TrackKind, string>> = {
  reps: "reps",
  duration: "s",
  score: "pts",
};

/**
 * Define a custom goal (metric and track). It joins test days at the end of the
 * fixed order once it has an active goal. Score goals need a rubric.
 */
export function trackEvents(input: {
  trackId: string;
  name: string;
  kind: string;
  protocol: string;
  rubric: readonly string[];
}): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const kind = trackKinds.find((entry) => entry === input.kind);

  if (!kind) return { ok: false, error: "Choose how the goal is measured." };
  const protocol = input.protocol.trim();

  if (protocol.length > limits.note)
    return { ok: false, error: `Keep the test protocol to ${limits.note} characters.` };
  const rubric = input.rubric.map((criterion) => criterion.trim());

  if (kind === "score") {
    if (!rubric.length || rubric.some((criterion) => !criterion))
      return { ok: false, error: "Name every criterion, or remove empty ones." };

    if (rubric.length > limits.rubricCriteria)
      return { ok: false, error: `Use up to ${limits.rubricCriteria} criteria.` };

    if (rubric.some((criterion) => criterion.length > limits.criterion))
      return { ok: false, error: `Keep each criterion to ${limits.criterion} characters.` };
  }

  return {
    ok: true,
    value: [
      { type: "metric.defined", payload: { metricId: input.trackId, name } },
      {
        type: "track.defined",
        payload: {
          trackId: input.trackId,
          metricId: input.trackId,
          variant: "standard",
          kind,
          unit: trackUnits[kind],
          direction: "higher",
          protocol,
          ...(kind === "score" ? { rubric } : {}),
        },
      },
    ],
  };
}

/** Add or change one of the user's equipment items. The kind is fixed once added. */
export function equipmentItemEvents(
  projection: Projection,
  input: { equipmentId: string; kind: string; name: string; loadKg: string },
): Checked<EventDraft[]> {
  const existing = projection.equipment.get(input.equipmentId);
  const kind = existing?.kind ?? equipmentKinds.find((entry) => entry === input.kind);

  if (!kind) return { ok: false, error: "Choose what kind of equipment this is." };
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const weighted = weightedEquipmentKinds.includes(kind);
  const loadKg = weighted && input.loadKg.trim() ? parseNumber(input.loadKg) : null;

  if (loadKg !== null && (!Number.isFinite(loadKg) || loadKg <= 0 || loadKg > limits.loadKg))
    return { ok: false, error: `Enter a weight above 0 and up to ${limits.loadKg} kg.` };
  const load = loadKg === null ? {} : { loadKg };

  if (!existing) {
    if (projection.equipment.size >= limits.equipmentItems)
      return { ok: false, error: `Keep up to ${limits.equipmentItems} items.` };

    return {
      ok: true,
      value: [
        {
          type: "equipment.added",
          payload: { equipmentId: input.equipmentId, kind, name, ...load },
        },
      ],
    };
  }

  if (existing.name === name && existing.loadKg === loadKg) return { ok: true, value: [] };

  return {
    ok: true,
    value: [
      { type: "equipment.changed", payload: { equipmentId: input.equipmentId, name, ...load } },
    ],
  };
}

/** Define or change a named equipment preset such as "Gym". */
export function equipmentPresetEvents(
  projection: Projection,
  input: { presetId: string; name: string; equipmentIds: readonly string[] },
): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };

  const equipmentIds = [...projection.equipment.keys()].filter((id) =>
    input.equipmentIds.includes(id),
  );

  if (!equipmentIds.length) return { ok: false, error: "Choose at least one item." };
  const existing = projection.equipmentPresets.get(input.presetId);
  const payload = { presetId: input.presetId, name, equipmentIds };

  if (!existing) return { ok: true, value: [{ type: "equipment.preset-defined", payload }] };

  if (existing.name === name && existing.equipmentIds.join() === equipmentIds.join())
    return { ok: true, value: [] };

  return { ok: true, value: [{ type: "equipment.preset-changed", payload }] };
}

/** Save today's equipment; an empty selection clears the filter. */
export function todayEquipmentEvents(
  projection: Projection,
  input: { equipmentIds: readonly string[]; presetId: string | null },
): Checked<EventDraft[]> {
  const equipmentIds = [...projection.equipment.keys()].filter((id) =>
    input.equipmentIds.includes(id),
  );

  const presetId =
    input.presetId && projection.equipmentPresets.has(input.presetId) ? input.presetId : null;

  return {
    ok: true,
    value: [
      {
        type: "equipment.today-set",
        payload: { equipmentIds, ...(presetId && equipmentIds.length ? { presetId } : {}) },
      },
    ],
  };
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
