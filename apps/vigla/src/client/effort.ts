import type { ExerciseUnit } from "../domain/index.ts";

/**
 * How hard a set was, asked in plain words and stored as RPE 1–10 in the set's
 * events. Reps ask for the reps left in reserve; seconds ask for an effort word.
 */
export type EffortChoice = { label: string; rpe: number };

export const effortChoices: Record<ExerciseUnit, readonly EffortChoice[]> = {
  reps: [
    { label: "0", rpe: 10 },
    { label: "1", rpe: 9 },
    { label: "2", rpe: 8 },
    { label: "3", rpe: 7 },
    { label: "4+", rpe: 6 },
  ],
  seconds: [
    { label: "max", rpe: 10 },
    { label: "hard", rpe: 9 },
    { label: "medium", rpe: 8 },
    { label: "easy", rpe: 6 },
  ],
};

/** The question above the choices, and a one-line hint under it. */
export const effortQuestion: Record<ExerciseUnit, { label: string; hint: string }> = {
  reps: { label: "Reps left?", hint: "How many more could you have done?" },
  seconds: { label: "Effort", hint: "How close to your limit was it?" },
};

/**
 * The choice a stored RPE falls under: reps 10→0, 9→1, 8→2, 7→3, ≤6→4+; seconds
 * 10 max, 9 hard, 7–8 medium, ≤6 easy. Every stored value 1–10 maps to one choice.
 */
export function effortLabel(unit: ExerciseUnit, rpe: number) {
  if (unit === "reps") return rpe >= 10 ? "0" : rpe <= 6 ? "4+" : String(10 - rpe);

  return rpe >= 10 ? "max" : rpe === 9 ? "hard" : rpe >= 7 ? "medium" : "easy";
}

/** "2 left" or "hard" for a saved set; "effort" when the unit is not known. */
export function effortText(unit: ExerciseUnit | null, rpe: number) {
  if (!unit) return "effort";

  return unit === "reps" ? `${effortLabel(unit, rpe)} left` : effortLabel(unit, rpe);
}

/** The RPE typed into a set, or null for none or text that is not one. */
export function typedRpe(text: string) {
  const rpe = Number(text);

  return text && Number.isInteger(rpe) && rpe >= 1 && rpe <= 10 ? rpe : null;
}

/**
 * The RPE text after tapping a choice: the choice's RPE, or nothing when the tapped
 * choice is already selected, so a second tap clears the optional answer.
 */
export function tapEffort(unit: ExerciseUnit, text: string, choice: EffortChoice) {
  const rpe = typedRpe(text);

  return rpe !== null && effortLabel(unit, rpe) === choice.label ? "" : String(choice.rpe);
}

/** Effort or note hold a value, so the "More" fold opens to show it. */
export const hasMoreInput = (value: { rpe: string; note: string }) =>
  !!value.rpe || !!value.note.trim();
