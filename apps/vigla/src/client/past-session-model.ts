import { z } from "zod";
import { limits } from "../domain/index.ts";
import { withExercise, type SetInput, type SetRow } from "./set-events.ts";
import type { Field } from "./session-model.ts";

/**
 * "Log past session": date, length and sets typed at once and saved together. The
 * form is kept on the device until it is saved or discarded.
 */
export type Model = {
  date: string;
  /** "HH:MM", or empty when the start time is not known. */
  time: string;
  minutes: string;
  /** Stable keys keep focus in a row while others change. */
  rows: SetRow[];
  nextKey: number;
  confirmDiscard: boolean;
};

export type Message =
  | { kind: "date"; text: string }
  | { kind: "time"; text: string }
  | { kind: "minutes"; text: string }
  | { kind: "row-input"; key: string; field: Field; text: string }
  | { kind: "row-pick"; key: string; exerciseId: string }
  /** A new row repeats the last row's exercise and load. */
  | { kind: "row-add" }
  | { kind: "row-remove"; key: string }
  | { kind: "discard-open" }
  | { kind: "keep" }
  /** Discarded or saved: the form starts over. */
  | { kind: "reset"; today: string };

const defaultMinutes = "30";

/** More rows than a session needs; keeps the stored form small. */
const maxRows = 100;

const row = (
  key: number,
  input: { [Key in keyof SetInput]?: string | undefined } = {},
): SetRow => ({
  key: `row-${key}`,
  exerciseId: input.exerciseId ?? "",
  amount: input.amount ?? "",
  load: input.load ?? "",
  rpe: input.rpe ?? "",
  note: input.note ?? "",
});

const fresh = (today: string): Model => ({
  date: today,
  time: "",
  minutes: defaultMinutes,
  rows: [row(1)],
  nextKey: 2,
  confirmDiscard: false,
});

/** The form as kept on the device; keys are given again when it is restored. */
export type StoredForm = { date: string; time: string; minutes: string; rows: SetInput[] };

const storedFormSchema = z.object({
  date: z.string().max(10),
  // Forms stored before the start time existed have none.
  time: z.string().max(5).default(""),
  minutes: z.string().max(10),
  rows: z
    .array(
      z.object({
        exerciseId: z.string().max(200),
        amount: z.string().max(40),
        load: z.string().max(40),
        rpe: z.string().max(4),
        note: z.string().max(limits.note * 2),
      }),
    )
    .min(1)
    .max(maxRows),
});

/** Validate what the device stored; anything else is ignored. */
export function parseStoredForm(value: unknown): StoredForm | null {
  const parsed = storedFormSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

const formOf = (model: Model): StoredForm => ({
  date: model.date,
  time: model.time,
  minutes: model.minutes,
  rows: model.rows.map(({ key: _key, ...input }) => input),
});

/** Something typed that discarding would lose. */
export const hasInput = (model: Model, today: string) =>
  JSON.stringify(formOf(model)) !== JSON.stringify(formOf(fresh(today)));

/** What to keep on the device; null removes it, also for an untouched form. */
export const storedForm = (model: Model, today: string): StoredForm | null =>
  hasInput(model, today) ? formOf(model) : null;

/** A new form, or the one kept on the device. */
export function init(today: string, stored: StoredForm | null = null): Model {
  if (!stored) return fresh(today);

  return {
    date: stored.date,
    time: stored.time,
    minutes: stored.minutes,
    rows: stored.rows.map((input, index) => row(index + 1, input)),
    nextKey: stored.rows.length + 1,
    confirmDiscard: false,
  };
}

export function update(model: Model, message: Message): Model {
  const change = (key: string, edit: (current: SetRow) => SetRow): Model => ({
    ...model,
    rows: model.rows.map((current) => (current.key === key ? edit(current) : current)),
  });

  switch (message.kind) {
    case "date":
      return { ...model, date: message.text };
    case "time":
      return { ...model, time: message.text };
    case "minutes":
      return { ...model, minutes: message.text };
    case "row-input":
      return change(message.key, (current) => ({
        ...current,
        [message.field]: message.text,
      }));
    case "row-pick":
      // The same rule as the live session: a changed exercise clears what was typed.
      return change(message.key, (current) => withExercise(current, message.exerciseId));
    case "row-add": {
      if (model.rows.length >= maxRows) return model;
      const last = model.rows.at(-1);

      return {
        ...model,
        rows: [
          ...model.rows,
          row(model.nextKey, {
            exerciseId: last?.exerciseId,
            load: last?.load,
          }),
        ],
        nextKey: model.nextKey + 1,
      };
    }

    case "row-remove":
      return model.rows.length > 1
        ? {
            ...model,
            rows: model.rows.filter((current) => current.key !== message.key),
          }
        : model;
    case "discard-open":
      return { ...model, confirmDiscard: true };
    case "keep":
      return { ...model, confirmDiscard: false };
    case "reset":
      return fresh(message.today);
  }
}
