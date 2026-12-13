import { describe, expect, it } from "vitest";
import { baselineChangeText, changes, localToday, relativeTime, signed, weekOf } from "./format.ts";

describe("display formatting", () => {
  it("signs changes in native units with a real minus sign", () => {
    expect([signed(2), signed(-1.25), signed(0)]).toEqual(["+2", "−1.3", "±0"]);
  });

  it("uses the device's calendar date, not UTC", () => {
    expect(localToday(new Date(2026, 11, 7, 23, 59).getTime())).toBe("2026-12-07");
    expect(localToday(new Date(2026, 0, 1, 0, 1).getTime())).toBe("2026-01-01");
  });

  it("spans Monday to Sunday across a month boundary", () => {
    expect(weekOf("2026-12-03")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weekOf("2026-12-06")[0]).toBe("2026-11-30");
  });

  it("describes the last sync time", () => {
    const now = new Date(2026, 11, 7, 12, 0).getTime();

    expect(relativeTime(null, now)).toBe("never");
    expect(relativeTime(now - 20_000, now)).toBe("just now");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(relativeTime(new Date(2026, 11, 3, 9, 0).getTime(), now)).toBe("Dec 3");
  });

  it("pluralises pending changes", () => {
    expect([changes(1), changes(3)]).toEqual(["1 change", "3 changes"]);
  });

  it("explains a baseline that no longer counts and what replaces it", () => {
    expect(baselineChangeText({ resultId: "r", reason: "discarded" }, true)).toBe(
      "The chosen baseline is from a discarded test day, so it no longer counts. The first counted result after setting the target is used instead.",
    );
    expect(baselineChangeText({ resultId: "r", reason: "voided" }, false)).toMatch(
      /was voided.*no baseline until/,
    );
  });
});
