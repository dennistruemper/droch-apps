import * as v from "valibot";
import { uuidSchema } from "@repo/shared/validation";
import { hlcSchema, type Hlc } from "./hlc.ts";

/** Canonical JSON (sorted keys) so event equality does not depend on key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;

  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;

  return JSON.stringify(value);
}

export type Envelope<Type extends string = string, Payload = unknown> = {
  id: Hlc;
  type: Type;
  version: number;
  actorId: string;
  occurredAt: string;
  payload: Payload;
};

const isoWithOffset =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Whether the written local date and time exist on the calendar: `Date` rolls an
 * impossible date such as February 31 over into March, so the fields must survive
 * a round trip unchanged.
 */
function isCalendarTime(value: string) {
  const match = isoWithOffset.exec(value);

  if (!match || Number.isNaN(Date.parse(value))) return false;
  const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
  const time = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));

  return (
    time.getUTCFullYear() === year &&
    time.getUTCMonth() === month! - 1 &&
    time.getUTCDate() === day &&
    time.getUTCHours() === hour &&
    time.getUTCMinutes() === minute &&
    time.getUTCSeconds() === second
  );
}

/** Domain time, ISO 8601 with a local offset. It never decides order. */
export const occurredAtSchema = v.pipe(
  v.string(),
  v.maxLength(40),
  v.check(isCalendarTime, "Expected ISO 8601 time with offset"),
);

export const envelopeSchema = v.strictObject({
  id: hlcSchema,
  type: v.pipe(v.string(), v.maxLength(64), v.regex(/^[a-z]+(?:\.[a-z][a-z-]*)+$/u)),
  version: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(1000)),
  actorId: uuidSchema,
  occurredAt: occurredAtSchema,
  payload: v.unknown(),
});

/** The local calendar date an event happened on, as written with its offset. */
export function localDate(occurredAt: string) {
  return occurredAt.slice(0, 10);
}

/** Format a time with the device's local offset, e.g. 2026-12-06T09:30:00.000+01:00. */
export function localIso(time: number, offsetMinutes = -new Date(time).getTimezoneOffset()) {
  const shifted = new Date(time + offsetMinutes * 60000).toISOString().slice(0, 23);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);

  return `${shifted}${sign}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}
