import {
  limits,
  localIso,
  type ExerciseUnit,
  type PayloadOf,
  type TrainingSet,
  type EventDraft,
} from "../domain/index.ts";
import { parseNumber, type Checked } from "./form-check.ts";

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

  if (!input.amount.trim())
    return { ok: false, error: explain(label, `enter the ${unit}.`), field: "amount" };

  if (!Number.isFinite(amount) || amount < 0 || amount > maximum)
    return {
      ok: false,
      error: explain(label, `enter ${unit} from 0 to ${maximum}.`),
      field: "amount",
    };

  if (unit === "reps" && !Number.isInteger(amount))
    return { ok: false, error: explain(label, `reps are whole numbers.`), field: "amount" };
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
  /**
   * When no start time was typed, `time` ("HH:MM:SS") is taken as the finish: people
   * log a session after doing it, so it ends now (or at noon on another day) and
   * starts `minutes` earlier, never before midnight of its date. The session records
   * that its start time is unknown.
   */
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

  const local = (clockTime: string) =>
    Date.parse(`${input.date}T${clockTime}Z`) - clock.offsetMinutes * 60000;

  const length = minutes * 60000;

  const start = time
    ? local(`${time}:00`)
    : Math.max(local(clock.time), local("00:00:00") + length) - length;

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
        occurredAt: localIso(start + length, clock.offsetMinutes),
      },
    ],
  };
}
