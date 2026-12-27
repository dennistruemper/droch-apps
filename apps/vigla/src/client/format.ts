import {
  addDays,
  type BaselineChange,
  type Contribution,
  type EquipmentItem,
  type TestDay,
  type TrackKind,
  type TrainingSet,
} from "../domain/index.ts";
import { effortText } from "./effort.ts";
import type { FinalRejection } from "../contracts/index.ts";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const utc = (date: string) => new Date(`${date}T12:00:00Z`);

/** Stored contribution weights are shown as "full" (counts 1) and "half" (0.5). */
export const weightLabel = (weight: Contribution) => (weight === "primary" ? "full" : "half");

/** "1 change", "3 changes". */
export const changes = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

/** "1 week", "3 weeks". */
export const weeks = (count: number) => `${count} ${count === 1 ? "week" : "weeks"}`;

const areas: Record<string, string> = {
  metric: "Metric",
  track: "Track",
  goal: "Goal",
  exercise: "Exercise",
  equipment: "Equipment",
  schedule: "Test cadence",
  mail: "Email",
  test: "Test day",
  training: "Training",
};

/** "Training: set logged" for "training.set-logged". */
export function eventLabel(type: string) {
  const [area = "", fact = ""] = type.split(".");

  return `${areas[area] ?? area}: ${fact.replaceAll("-", " ")}`;
}

const rejectionTexts: Record<FinalRejection, string> = {
  invalid: "not valid",
  "too-large": "too large",
  "id-conflict": "another entry was kept",
};

export const rejectionText = (reason: FinalRejection) => rejectionTexts[reason];

export const monthShort = (date: string) => months[utc(date).getUTCMonth()]!;
export const monthDay = (date: string) => `${monthShort(date)} ${utc(date).getUTCDate()}`;
export const monthDayYear = (date: string) => `${monthDay(date)}, ${utc(date).getUTCFullYear()}`;
export const weekday = (date: string) => weekdays[utc(date).getUTCDay()]!;

export const longDay = (date: string) =>
  `${weekdayNames[utc(date).getUTCDay()]}, ${monthDay(date)}`;

export const dayOfMonth = (date: string) => utc(date).getUTCDate();

/** Signed change in native units with a real minus sign. */
export function signed(value: number) {
  if (value > 0) return `+${formatValue(value)}`;

  return value < 0 ? `−${formatValue(Math.abs(value))}` : "±0";
}

export function formatValue(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * A track unit in words that agree with the number: "1 rep", "2 reps", "1 point",
 * "8 points"; seconds stay "s". Without a value, the plural for column headings.
 */
export function unitText(unit: string, value?: number) {
  const one = value !== undefined && Math.abs(value) === 1;

  if (unit === "reps") return one ? "rep" : "reps";

  if (unit === "pts") return one ? "point" : "points";

  return unit;
}

/** "8 reps", "1 rep", "42 s", "6 points". */
export const valueText = (value: number, unit: string) =>
  `${formatValue(value)} ${unitText(unit, value)}`;

/** "+1 rep", "−3 s", "±0 points". */
export const signedText = (value: number, unit: string) =>
  `${signed(value)} ${unitText(unit, value)}`;

/** "Mar 3", with the year when it is not the year of `today`. */
export const dateText = (date: string, today: string) =>
  date.slice(0, 4) === today.slice(0, 4) ? monthDay(date) : monthDayYear(date);

/** "↑2", "↓1.5" or "→": the arrows of a change, as on Today. */
export function arrowText(value: number) {
  if (value > 0) return `↑${formatValue(value)}`;

  return value < 0 ? `↓${formatValue(Math.abs(value))}` : "→";
}

/** The spoken form of a change arrow: "up 2", "down 1.5", "unchanged". */
export function arrowLabel(value: number) {
  if (value > 0) return `up ${formatValue(value)}`;

  return value < 0 ? `down ${formatValue(Math.abs(value))}` : "unchanged";
}

/** The device's local calendar date. */
export function localToday(now = Date.now()) {
  const date = new Date(now);

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Monday to Sunday of the week containing a date. */
export function weekOf(date: string) {
  const offset = (utc(date).getUTCDay() + 6) % 7;
  const monday = addDays(date, -offset);

  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

export function relativeTime(time: number | null, now: number) {
  if (time === null) return "never";
  const minutes = Math.round((now - time) / 60000);

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes} min ago`;

  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;

  return monthDay(localToday(time));
}

/** "18:04", the local clock time a domain time was written with. */
export const clockTime = (occurredAt: string) => occurredAt.slice(11, 16);

const baselineReasons: Record<BaselineChange["reason"], string> = {
  voided: "was voided",
  discarded: "is from a discarded test day",
  unfinished: "is from a test day that is not completed",
  extra: "is from an extra test day, which does not count",
  replaced: "was replaced or skipped later on its test day",
  unknown: "is not on this device",
};

/** Why the baseline a goal page shows is not the chosen one, in one sentence pair. */
export const baselineChangeText = (change: BaselineChange, hasFallback: boolean) =>
  `The chosen baseline ${baselineReasons[change.reason]}, so it no longer counts. ${
    hasFallback
      ? "The first counted result after setting the target is used instead."
      : "There is no baseline until a counted test day records this goal."
  }`;

/** "1 test", "7 tests". */
export const testsText = (count: number) => `${count} ${count === 1 ? "test" : "tests"}`;

/** How a goal is measured, as the goal page names it. */
export const trackKindLabels: Readonly<Record<TrackKind, string>> = {
  score: "Rubric score",
  duration: "Duration, seconds",
  reps: "Repetitions",
};

/** "Kettlebell · 10 kg". */
export function itemText(item: EquipmentItem) {
  return item.loadKg === null ? item.name : `${item.name} · ${formatValue(item.loadKg)} kg`;
}

/** A set's amount with its unit: "8 reps", "30 s". */
export function setAmountText(set: Pick<TrainingSet, "amount">) {
  return set.amount.kind === "reps"
    ? `${formatValue(set.amount.reps)} reps`
    : `${formatValue(set.amount.seconds)} s`;
}

/** A set's amount for session summaries, reps without their unit: "8", "30 s". */
export function compactAmountText(set: Pick<TrainingSet, "amount">) {
  return set.amount.kind === "reps"
    ? formatValue(set.amount.reps)
    : `${formatValue(set.amount.seconds)} s`;
}

/** "+5 kg", "−10 kg". */
export const loadText = (load: number) =>
  `${load < 0 ? "−" : "+"}${formatValue(Math.abs(load))} kg`;

/** "30 s · −10 kg · hard", a saved set without its exercise. */
export function setDetails(set: Pick<TrainingSet, "amount" | "loadKg" | "rpe">) {
  return [
    setAmountText(set),
    ...(set.loadKg === null ? [] : [loadText(set.loadKg)]),
    ...(set.rpe === null ? [] : [effortText(set.amount.kind, set.rpe)]),
  ].join(" · ");
}

/** "1:05", the time since a set. */
export function restText(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "4 recorded, 1 skipped". */
export function testDayEntriesText(day: Pick<TestDay, "entries">) {
  const entries = [...day.entries.values()];
  const skipped = entries.filter((entry) => entry.kind === "skipped").length;

  return `${entries.length - skipped} recorded${skipped ? `, ${skipped} skipped` : ""}`;
}
