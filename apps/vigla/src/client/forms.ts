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
  type ExerciseUnit,
  type PayloadOf,
  type TrackKind,
  type TrainingSet,
  type Schedule,
  type Contribution,
  type EventDraft,
  type Goal,
  type Projection,
  type Result,
  type Track,
} from "../domain/index.ts";
import { monthDay } from "./format.ts";

/** One set as typed; the exercise decides whether `amount` is reps or seconds. */
export type SetInput = {
  exerciseId: string;
  amount: string;
  load: string;
  rpe: string;
  note: string;
};

export type SetRow = SetInput & { key: string };

/**
 * The set with another exercise. Everything typed belongs to the exercise it was typed
 * for, so changing a chosen exercise clears amount, load, effort and note; values typed
 * before the first exercise was chosen stay.
 */
export function withExercise<T extends SetInput>(input: T, exerciseId: string): T {
  if (input.exerciseId === exerciseId) return input;

  return input.exerciseId
    ? { ...input, exerciseId, amount: "", load: "", rpe: "", note: "" }
    : { ...input, exerciseId };
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const parseNumber = (text: string) => Number(text.trim().replace(",", ".").replace("−", "-"));

type SetFields = Omit<PayloadOf<"training.set-logged">, "setId" | "sessionId" | "exerciseId">;

/** "Reps" or "Seconds", the label of a set's amount field. */
export const unitLabel = (unit: ExerciseUnit) => (unit === "reps" ? "Reps" : "Seconds");

/** "Set 2: enter reps…" with a label, "Enter reps…" without one. */
const explain = (label: string, text: string) =>
  label ? label + text : text.charAt(0).toUpperCase() + text.slice(1);

/** Check a set's amount, load, effort (RPE) and note against the event schema's bounds. */
function setFields(
  input: Omit<SetInput, "exerciseId">,
  unit: ExerciseUnit,
  label: string,
): Checked<SetFields> {
  const amount = parseNumber(input.amount);
  const maximum = unit === "reps" ? limits.reps : limits.seconds;

  if (!input.amount.trim() || !Number.isFinite(amount) || amount < 0 || amount > maximum)
    return { ok: false, error: explain(label, `enter ${unit} from 0 to ${maximum}.`) };

  if (unit === "reps" && !Number.isInteger(amount))
    return { ok: false, error: explain(label, `reps are whole numbers.`) };
  const load = input.load.trim() ? parseNumber(input.load) : null;

  if (load !== null && (!Number.isFinite(load) || Math.abs(load) > limits.loadKg))
    return {
      ok: false,
      error: explain(label, `extra load is up to ${limits.loadKg} kg, negative for assistance.`),
    };
  // Effort is typed as RPE by its choice buttons; anything else is a damaged draft.
  const rpe = input.rpe ? Number(input.rpe) : null;

  if (rpe !== null && (!Number.isInteger(rpe) || rpe < limits.rpe.min || rpe > limits.rpe.max))
    return { ok: false, error: explain(label, `choose the effort again.`) };
  const note = input.note.trim();

  if (note.length > limits.note)
    return { ok: false, error: explain(label, `keep the note to ${limits.note} characters.`) };

  return {
    ok: true,
    value: {
      ...(unit === "reps" ? { reps: amount } : { seconds: Math.round(amount * 10) / 10 }),
      ...(load === null ? {} : { loadKg: load }),
      ...(rpe === null ? {} : { rpe }),
      ...(note ? { note } : {}),
    },
  };
}

/**
 * One set of the running session, logged now. `unit` is the exercise's unit, or null
 * when the exercise is unknown. `label` prefixes errors, e.g. "Set 2: ".
 */
export function setEvents(
  input: SetInput,
  unit: ExerciseUnit | null,
  ids: { setId: string; sessionId: string },
  label = "",
): Checked<EventDraft[]> {
  if (!input.exerciseId || !unit)
    return { ok: false, error: explain(label, `choose an exercise.`) };
  const fields = setFields(input, unit, label);

  if (!fields.ok) return fields;

  return {
    ok: true,
    value: [
      {
        type: "training.set-logged",
        payload: { ...ids, exerciseId: input.exerciseId, ...fields.value },
      },
    ],
  };
}

/**
 * A forgotten set added to a finished session. It is logged at the session's end, so
 * the session keeps its day and length and the set stays inside it.
 */
export function addedSetEvents(
  input: SetInput,
  unit: ExerciseUnit | null,
  session: { id: string; finishedAt: string | null },
  setId: string,
  label = "",
): Checked<EventDraft[]> {
  if (!session.finishedAt)
    return { ok: false, error: "Add sets to a running session from the session screen." };
  const checked = setEvents(input, unit, { setId, sessionId: session.id }, label);

  return checked.ok
    ? {
        ok: true,
        value: checked.value.map((draft) => ({ ...draft, occurredAt: session.finishedAt! })),
      }
    : checked;
}

/** Something typed beyond the exercise and the load the entry was opened with. */
export const hasSetInput = (input: SetInput, prefillLoad = "") =>
  !!(
    input.amount.trim() ||
    input.rpe ||
    input.note.trim() ||
    input.load.trim() !== prefillLoad.trim()
  );

/** Correct a logged set; only changed fields become an event. The unit stays the set's. */
export function setCorrectionEvents(
  set: Pick<TrainingSet, "id" | "amount" | "loadKg" | "rpe" | "note">,
  input: Omit<SetInput, "exerciseId">,
): Checked<EventDraft[]> {
  const fields = setFields(input, set.amount.kind, "");

  if (!fields.ok) return fields;
  const { reps, seconds, loadKg, rpe, note } = fields.value;
  const amount = set.amount.kind === "reps" ? set.amount.reps : set.amount.seconds;

  const changes = {
    ...(reps !== undefined && reps !== amount ? { reps } : {}),
    ...(seconds !== undefined && seconds !== amount ? { seconds } : {}),
    ...((loadKg ?? null) === set.loadKg ? {} : { loadKg: loadKg ?? null }),
    ...((rpe ?? null) === set.rpe ? {} : { rpe: rpe ?? null }),
    ...((note ?? null) === set.note ? {} : { note: note ?? null }),
  };

  return {
    ok: true,
    value: Object.keys(changes).length
      ? [{ type: "training.set-corrected", payload: { setId: set.id, ...changes } }]
      : [],
  };
}

/**
 * Events for a past session written at once. The duration is encoded as the time
 * between the start and finish events, which both carry domain time.
 */
export function sessionEvents(
  input: { date: string; time?: string; minutes: string; rows: readonly SetInput[] },
  ids: { sessionId: string; setIds: readonly string[] },
  /** `time` ("HH:MM:SS") is used when no start time was typed; the session says so. */
  clock: { time: string; offsetMinutes: number },
  unitOf: (exerciseId: string) => ExerciseUnit | null,
): Checked<EventDraft[]> {
  const minutes = Number(input.minutes);
  const time = input.time?.trim() ?? "";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "Choose a date." };

  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return { ok: false, error: "Enter the start time as hours and minutes, or leave it empty." };

  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)
    return { ok: false, error: "Enter the session length in whole minutes (1–600)." };

  if (!input.rows.length) return { ok: false, error: "Add at least one set." };

  const start =
    Date.parse(`${input.date}T${time ? `${time}:00` : clock.time}Z`) - clock.offsetMinutes * 60000;

  const startedAt = localIso(start, clock.offsetMinutes);
  const sets: EventDraft[] = [];

  for (const [index, row] of input.rows.entries()) {
    const set = setEvents(
      row,
      row.exerciseId ? unitOf(row.exerciseId) : null,
      { setId: ids.setIds[index]!, sessionId: ids.sessionId },
      `Set ${index + 1}: `,
    );

    if (!set.ok) return set;
    sets.push(...set.value.map((draft) => ({ ...draft, occurredAt: startedAt })));
  }

  return {
    ok: true,
    value: [
      {
        type: "training.session-started",
        payload: { sessionId: ids.sessionId, ...(time ? {} : { timeUnknown: true }) },
        occurredAt: startedAt,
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
  } else if (track?.kind === "reps") {
    // A reps target is a whole number of reps, at least one.
    if (!/^\d+$/.test(input.target.trim()) || target < 1 || target > limits.resultValue)
      return { ok: false, error: `Enter whole reps from 1 to ${limits.resultValue}.` };
  } else if (
    !input.target.trim() ||
    !Number.isFinite(target) ||
    target <= 0 ||
    target > limits.resultValue
  )
    return { ok: false, error: `Enter a target above 0 and up to ${limits.resultValue}.` };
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
    unit: ExerciseUnit;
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
      payload: {
        exerciseId: input.exerciseId,
        name,
        equipment: equipment.value,
        unit: input.unit,
      },
    });
  else {
    if (existing.name !== name)
      events.push({ type: "exercise.renamed", payload: { exerciseId: input.exerciseId, name } });

    if (existing.unit !== input.unit)
      events.push({
        type: "exercise.unit-set",
        payload: { exerciseId: input.exerciseId, unit: input.unit },
      });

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

/**
 * Save today's equipment; an empty selection clears the filter. "Floor only" selects
 * no items and shows only exercises that need nothing but the floor.
 */
export function todayEquipmentEvents(
  projection: Projection,
  input: { equipmentIds: readonly string[]; presetId: string | null; floorOnly?: boolean },
): Checked<EventDraft[]> {
  if (input.floorOnly)
    return {
      ok: true,
      value: [{ type: "equipment.today-set", payload: { equipmentIds: [], floorOnly: true } }],
    };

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

/**
 * Archive an exercise (it leaves pickers but keeps its sets) or restore it. Checked
 * against the projection at submit time, so a stale button writes nothing.
 */
export function exerciseArchiveEvents(
  projection: Projection,
  exerciseId: string,
  archived: boolean,
): Checked<EventDraft[]> {
  const exercise = projection.exercises.get(exerciseId);

  if (!exercise) return { ok: false, error: "This exercise no longer exists." };

  if (exercise.archived === archived)
    return {
      ok: false,
      error: archived ? "This exercise is already archived." : "This exercise is not archived.",
    };

  return {
    ok: true,
    value: [
      { type: archived ? "exercise.archived" : "exercise.restored", payload: { exerciseId } },
    ],
  };
}

/** Preset goals keep their name and stay; only custom goals are renamed or archived. */
export const isCustomTrack = (trackId: string) => !trackId.startsWith("preset:");

/** Rename a custom goal (its metric). Nothing changes for the same name. */
export function trackRenameEvents(
  projection: Projection,
  trackId: string,
  name: string,
): Checked<EventDraft[]> {
  const track = projection.tracks.get(trackId);

  if (!track || !isCustomTrack(trackId))
    return { ok: false, error: "Only your own goals can be renamed." };
  const trimmed = name.trim();

  if (!trimmed || trimmed.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };

  if (projection.metrics.get(track.metricId)?.name === trimmed) return { ok: true, value: [] };

  return {
    ok: true,
    value: [{ type: "metric.renamed", payload: { metricId: track.metricId, name: trimmed } }],
  };
}

/**
 * Archive a custom goal: it leaves Manage, test days and the focus chips, and its
 * active target retires as abandoned. Its results stay on its goal page.
 */
export function trackArchiveEvents(projection: Projection, trackId: string): Checked<EventDraft[]> {
  const track = projection.tracks.get(trackId);

  if (!track || !isCustomTrack(trackId) || track.archived)
    return { ok: false, error: "Only your own active goals can be archived." };

  const active = [...projection.goals.values()].find(
    (goal) => goal.trackId === trackId && goal.status.kind === "active",
  );

  return {
    ok: true,
    value: [
      ...(active
        ? [
            {
              type: "goal.retired" as const,
              payload: { goalId: active.id, reason: "abandoned" as const },
            },
          ]
        : []),
      { type: "track.archived", payload: { trackId } },
    ],
  };
}
