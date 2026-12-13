import * as v from "valibot";

// Valibot's built-in UUID, email and ISO date checks are looser than the rules the
// stored data and API were written against, so these keep the stricter patterns.
// They carry no message: text shown to a person comes from `validate`'s fallback.

/** RFC 9562 UUIDs (version 1–8, variant 10xx), plus the nil and max UUIDs. */
const uuidPattern =
  /^(?:[\da-fA-F]{8}-[\da-fA-F]{4}-[1-8][\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/u;

/** Plain addresses: no quoted parts, comments, IP literals or surrounding spaces. */
const emailPattern = /^(?:[\w'+-]+\.)*[\w'+-]*[\w+-]@(?:[A-Za-z\d][A-Za-z\d-]*\.)+[A-Za-z]{2,}$/u;

/** YYYY-MM-DD for a day that exists, including February 29 in leap years only. */
const isoDatePattern =
  /^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-8])))$/u;

export const uuidSchema = v.pipe(v.string(), v.regex(uuidPattern));

export const emailAddressSchema = v.pipe(v.string(), v.regex(emailPattern));

export const isoDateSchema = v.pipe(v.string(), v.regex(isoDatePattern));

/** A number other than NaN or ±Infinity. */
export const finiteNumberSchema = v.pipe(v.number(), v.finite());

/** An integer within ±(2^53 − 1). */
export const integerSchema = v.pipe(v.number(), v.safeInteger());

/**
 * A whole number from `min` to `max`. Every check reports `message`, so a person
 * sees one plain sentence however the value is wrong.
 */
export const integerBetween = (min: number, max: number, message: string) =>
  v.pipe(
    v.number(message),
    v.safeInteger(message),
    v.minValue(min, message),
    v.maxValue(max, message),
  );

export type Validated<T> = { success: true; output: T } | { success: false; message: string };

/**
 * Validates input whose first issue is shown to a person. Checks with their own
 * message keep it; every other issue reports `fallback`, so Valibot's default
 * English text ("Invalid length: …") never reaches the user.
 */
export function validate<const Schema extends v.GenericSchema>(
  schema: Schema,
  input: unknown,
  fallback: string,
): Validated<v.InferOutput<Schema>> {
  const result = v.safeParse(schema, input, { message: fallback });

  return result.success
    ? { success: true, output: result.output }
    : { success: false, message: result.issues[0]?.message ?? fallback };
}

/**
 * An error's message for a person. A ValiError from parsing a response carries
 * Valibot's default English text, so it reports `fallback` like a non-Error.
 */
export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && !v.isValiError(error) ? error.message : fallback;
