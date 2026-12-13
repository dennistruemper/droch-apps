import * as v from "valibot";

// Valibot's built-in UUID, email and ISO date checks are looser than the rules the
// stored data and API were written against, so these keep the stricter patterns.

/** RFC 9562 UUIDs (version 1–8, variant 10xx), plus the nil and max UUIDs. */
const uuidPattern =
  /^(?:[\da-fA-F]{8}-[\da-fA-F]{4}-[1-8][\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/u;

/** Plain addresses: no quoted parts, comments, IP literals or surrounding spaces. */
const emailPattern = /^(?:[\w'+-]+\.)*[\w'+-]*[\w+-]@(?:[A-Za-z\d][A-Za-z\d-]*\.)+[A-Za-z]{2,}$/u;

/** YYYY-MM-DD for a day that exists, including February 29 in leap years only. */
const isoDatePattern =
  /^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-8])))$/u;

export const uuidSchema = v.pipe(v.string(), v.regex(uuidPattern, "Invalid UUID"));

export const emailAddressSchema = v.pipe(
  v.string(),
  v.regex(emailPattern, "Invalid email address"),
);

export const isoDateSchema = v.pipe(v.string(), v.regex(isoDatePattern, "Invalid ISO date"));

/** A number other than NaN or ±Infinity. */
export const finiteNumberSchema = v.pipe(v.number(), v.finite());

/** An integer within ±(2^53 − 1). */
export const integerSchema = v.pipe(v.number(), v.safeInteger());
