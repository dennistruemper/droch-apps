import { describe, expect, it } from "vitest";
import {
  assertValidDrafts,
  limits,
  type EventDraft,
  type Goal,
  type Schedule,
} from "../domain/index.ts";
import { exerciseEvents } from "./exercise-events.ts";
import type { Checked } from "./form-check.ts";
import { goalEvents } from "./goal-events.ts";
import { correctionEvents, voidResultEvents } from "./result-events.ts";
import { sessionEvents, type SetRow } from "./set-events.ts";
import { cadenceEvents } from "./test-day-events.ts";
import { presetProjection, pushUps, row, unitOf } from "./form-test-fixtures.ts";

describe("form bounds", () => {
  const goal: Goal = {
    id: "g",
    trackId: "t",
    target: 40,
    targetDate: null,
    baselineResultId: null,
    setOn: "2026-09-01",
    setAt: "0000000000001:0000:phone001",
    status: { kind: "active" },
  };

  const session = (patch: Partial<SetRow>) =>
    sessionEvents(
      { date: "2026-12-04", minutes: "30", rows: [row(patch)] },
      { sessionId: "s", setIds: ["x"] },
      { time: "18:30:00", offsetMinutes: 60 },
      unitOf,
    );

  const result = { id: "r" };
  const reps = { kind: "reps" as const, rubric: null };
  const duration = { kind: "duration" as const, rubric: null };

  // A 4-week grid whose latest test week, 2026-11-30, has a counted test day.
  const current: Schedule = {
    everyWeeks: 4,
    since: "2026-11-02",
    lastTestDate: "2026-12-02",
    status: { kind: "next", week: "2026-12-28", weeksUntil: 3 },
    weeks: [
      { week: "2026-11-02", state: "done", testDayId: "nov" },
      { week: "2026-11-30", state: "done", testDayId: "dec" },
    ],
    counted: new Map([
      ["nov", "2026-11-02"],
      ["dec", "2026-11-30"],
    ]),
  };

  // Each pair is the largest accepted input and the smallest refused one.
  const cases: [string, () => Checked<EventDraft[]>, () => Checked<EventDraft[]>][] = [
    [
      "reps",
      () => session({ amount: String(limits.reps) }),
      () => session({ amount: String(limits.reps + 1) }),
    ],
    [
      "seconds",
      () => session({ exerciseId: "h1", amount: String(limits.seconds) }),
      () => session({ exerciseId: "h1", amount: String(limits.seconds + 0.1) }),
    ],
    [
      "load",
      () => session({ load: String(-limits.loadKg) }),
      () => session({ load: String(limits.loadKg + 0.5) }),
    ],
    ["rpe", () => session({ rpe: "10" }), () => session({ rpe: "11" })],
    [
      "set note",
      () => session({ note: "n".repeat(limits.note) }),
      () => session({ note: "n".repeat(limits.note + 1) }),
    ],
    [
      "goal target",
      () =>
        goalEvents(
          {
            trackId: "t",
            target: String(limits.resultValue),
            targetDate: "",
            baselineResultId: "",
          },
          goal,
          "g2",
        ),
      () =>
        goalEvents(
          {
            trackId: "t",
            target: String(limits.resultValue + 1),
            targetDate: "",
            baselineResultId: "",
          },
          null,
          "g2",
        ),
    ],
    [
      "exercise name",
      () =>
        exerciseEvents(presetProjection, {
          exerciseId: "e",
          name: "n".repeat(limits.name),
          contributions: new Map([[pushUps, "primary"]]),
          equipment: [],
          unit: "reps",
        }),
      () =>
        exerciseEvents(presetProjection, {
          exerciseId: "e",
          name: "n".repeat(limits.name + 1),
          contributions: new Map([[pushUps, "primary"]]),
          equipment: [],
          unit: "reps",
        }),
    ],
    [
      "corrected reps",
      () => correctionEvents(reps, result, { value: String(limits.resultValue), scores: [] }),
      () => correctionEvents(reps, result, { value: String(limits.resultValue + 1), scores: [] }),
    ],
    [
      "corrected seconds",
      () => correctionEvents(duration, result, { value: String(limits.seconds), scores: [] }),
      () => correctionEvents(duration, result, { value: String(limits.seconds + 1), scores: [] }),
    ],
    [
      "void reason",
      () => voidResultEvents(result, "r".repeat(limits.reason)),
      () => voidResultEvents(result, "r".repeat(limits.reason + 1)),
    ],
    [
      "cadence",
      () => cadenceEvents(current, "10", "2026-12-07"),
      () => cadenceEvents(current, "11", "2026-12-07"),
    ],
  ];

  it.each(cases)(
    "accepts %s up to the schema bound and never builds an invalid event",
    (_, ok, refused) => {
      const accepted = ok();
      expect(accepted.ok).toBe(true);
      expect(() => assertValidDrafts(accepted.ok ? accepted.value : [])).not.toThrow();
      const rejected = refused();
      expect(rejected.ok).toBe(false);
      expect(rejected.ok ? "" : rejected.error).not.toBe("");
    },
  );

  it("scores every rubric criterion before a correction", () => {
    const score = { kind: "score" as const, rubric: ["a", "b"] };
    expect(correctionEvents(score, result, { value: "", scores: [2] }).ok).toBe(false);
    expect(correctionEvents(score, result, { value: "", scores: [2, 1] })).toEqual({
      ok: true,
      value: [
        {
          type: "test.result-corrected",
          payload: { resultId: "r", value: 3, rubricScores: [2, 1] },
        },
      ],
    });
  });

  it("continues a new cadence from the last counted test week, or from this week", () => {
    // The next test week follows six weeks after the counted week of 2026-11-30.
    expect(cadenceEvents(current, "6", "2026-12-10")).toEqual({
      ok: true,
      value: [
        {
          type: "schedule.test-cadence-set",
          payload: { everyWeeks: 6, anchorWeek: "2027-01-11" },
        },
      ],
    });
    expect(cadenceEvents(current, "4", "2027-02-10")).toEqual({ ok: true, value: [] });
    // When that week has already passed, this week (Monday 2027-02-08) is the test week.
    expect(cadenceEvents(current, "6", "2027-02-10")).toMatchObject({
      value: [{ payload: { everyWeeks: 6, anchorWeek: "2027-02-08" } }],
    });

    // Before any test day, or with a due test week still open, the grid starts this week.
    const empty: Schedule = {
      ...current,
      since: null,
      weeks: [],
      status: { kind: "due", week: "2026-12-07" },
    };

    expect(cadenceEvents(empty, "6", "2026-12-10")).toMatchObject({
      value: [{ payload: { everyWeeks: 6, anchorWeek: "2026-12-07" } }],
    });
  });
});
