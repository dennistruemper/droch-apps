import {
  localIso,
  type Contribution,
  type EventDraft,
  type Goal,
  type Projection,
} from "../domain/index.ts";

export type SetRow = {
  key: string;
  exerciseId: string;
  unit: "reps" | "seconds";
  amount: string;
  load: string;
  rpe: string;
  note: string;
};

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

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

    if (!row.amount.trim() || !Number.isFinite(amount) || amount < 0)
      return { ok: false, error: `${label}: enter ${row.unit === "reps" ? "reps" : "seconds"}.` };

    if (row.unit === "reps" && !Number.isInteger(amount))
      return { ok: false, error: `${label}: reps are whole numbers.` };
    const load = row.load.trim() ? parseNumber(row.load) : null;

    if (load !== null && (!Number.isFinite(load) || Math.abs(load) > 500))
      return {
        ok: false,
        error: `${label}: extra load is a number of kilograms, negative for assistance.`,
      };
    const rpe = row.rpe ? Number(row.rpe) : null;
    const note = row.note.trim();

    if (note.length > 1000)
      return { ok: false, error: `${label}: keep the note under 1000 characters.` };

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
): Checked<EventDraft[]> {
  const target = parseNumber(input.target);

  if (!input.target.trim() || !Number.isFinite(target) || target < 0 || target > 100000)
    return { ok: false, error: "Enter a target." };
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

  if (!name || name.length > 80)
    return { ok: false, error: "Enter a name of up to 80 characters." };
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
