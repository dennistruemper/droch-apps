import { describe, expect, it } from "vitest";
import { limits } from "../domain/index.ts";
import {
  effortChoices,
  effortLabel,
  effortText,
  hasMoreInput,
  tapEffort,
  typedRpe,
} from "./effort.ts";

const stored = Array.from(
  { length: limits.rpe.max - limits.rpe.min + 1 },
  (_, index) => limits.rpe.min + index,
);

describe("effort", () => {
  it("stores each choice as an RPE the event schema accepts, and reads it back as that choice", () => {
    for (const unit of ["reps", "seconds"] as const)
      for (const choice of effortChoices[unit]) {
        expect(choice.rpe).toBeGreaterThanOrEqual(limits.rpe.min);
        expect(choice.rpe).toBeLessThanOrEqual(limits.rpe.max);
        expect(effortLabel(unit, choice.rpe)).toBe(choice.label);
      }
  });

  it("shows every stored RPE 1–10 as reps left or an effort word", () => {
    expect(stored.map((rpe) => effortText("reps", rpe))).toEqual([
      ...Array.from({ length: 6 }, () => "4+ left"),
      "3 left",
      "2 left",
      "1 left",
      "0 left",
    ]);
    expect(stored.map((rpe) => effortText("seconds", rpe))).toEqual([
      ...Array.from({ length: 6 }, () => "easy"),
      "medium",
      "medium",
      "hard",
      "max",
    ]);

    // Every stored value lands on a button, so a set from before stays selectable.
    for (const unit of ["reps", "seconds"] as const)
      for (const rpe of stored)
        expect(effortChoices[unit].map((choice) => choice.label)).toContain(effortLabel(unit, rpe));
  });

  it("selects with one tap and clears with a second tap on the same choice", () => {
    const [none, one, two] = [
      effortChoices.reps[0]!,
      effortChoices.reps[1]!,
      effortChoices.reps[2]!,
    ];

    expect(tapEffort("reps", "", two)).toBe("8");
    expect(tapEffort("reps", "8", two)).toBe("");
    expect(tapEffort("reps", "8", one)).toBe("9");
    expect(tapEffort("reps", "10", none)).toBe("");
    // An older RPE 5 shows as "4+" and a second "4+" clears it; 7 shows as "medium".
    expect(tapEffort("reps", "5", effortChoices.reps[4]!)).toBe("");
    expect(tapEffort("seconds", "7", effortChoices.seconds[2]!)).toBe("");
    expect(tapEffort("seconds", "7", effortChoices.seconds[1]!)).toBe("9");
  });

  it("reads only whole RPE 1–10 from typed text", () => {
    expect(["", "0", "1", "10", "11", "7.5", "x"].map(typedRpe)).toEqual([
      null,
      null,
      1,
      10,
      null,
      null,
      null,
    ]);
  });

  it("opens the More fold for an effort or a note, not for blank space", () => {
    expect(hasMoreInput({ rpe: "", note: "" })).toBe(false);
    expect(hasMoreInput({ rpe: "", note: "  " })).toBe(false);
    expect(hasMoreInput({ rpe: "9", note: "" })).toBe(true);
    expect(hasMoreInput({ rpe: "", note: "slow" })).toBe(true);
  });
});
