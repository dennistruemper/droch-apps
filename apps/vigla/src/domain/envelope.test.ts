import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { occurredAtSchema } from "./envelope.ts";

const valid = (value: string) => v.safeParse(occurredAtSchema, value).success;

describe("domain time", () => {
  it("accepts local times with an offset, also on leap days", () => {
    expect(
      [
        "2026-12-06T10:00+01:00",
        "2026-12-06T10:00:59.999-05:00",
        "2028-02-29T23:59:00Z",
        "2026-02-28T00:00:00+14:00",
      ].map(valid),
    ).toEqual([true, true, true, true]);
  });

  it("refuses dates and times that do not exist on the calendar", () => {
    expect(
      [
        "2026-02-31T10:00:00+01:00",
        "2026-02-29T10:00:00+01:00",
        "2026-04-31T10:00:00+01:00",
        "2026-13-01T10:00:00+01:00",
        "2026-12-00T10:00:00+01:00",
        "2026-12-06T24:00:00+01:00",
        "2026-12-06T10:60:00+01:00",
        "2026-12-06T10:00:60+01:00",
        "2026-12-06T10:00:00",
        "yesterday",
      ].map(valid),
    ).toEqual(Array.from({ length: 10 }, () => false));
  });
});
