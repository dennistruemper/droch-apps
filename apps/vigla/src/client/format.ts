import { addDays, type Contribution } from "../domain/index.ts";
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
  "id-conflict": "another entry has the same ID",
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
