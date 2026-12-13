import { describe, expect, it } from "vitest";
import { payloadSchemas, readPayload, type EventType } from "./events.ts";

/** The latest payload as read, or the reason it is refused. */
function read(type: EventType, payload: unknown, version = type === "exercise.defined" ? 2 : 1) {
  const checked = readPayload(type, version, payload);

  return checked.ok ? checked.payload : checked.reason;
}

const id = "preset:exercise-plank";

/** Every type with a valid payload, and the payload as read when it differs. */
const accepted: [EventType, unknown, unknown?][] = [
  [
    "metric.defined",
    { metricId: "m", name: " Squat ", shortName: " Sq " },
    { metricId: "m", name: "Squat", shortName: "Sq" },
  ],
  ["metric.defined", { metricId: "m", name: "n".repeat(80) }],
  ["metric.renamed", { metricId: "m", name: "Hang" }],
  ["metric.archived", { metricId: "m" }],
  [
    "track.defined",
    {
      trackId: "t",
      metricId: "m",
      variant: " Max ",
      kind: "score",
      unit: " pts ",
      direction: "lower",
      protocol: " p ",
      rubric: [" a ", "b"],
    },
    {
      trackId: "t",
      metricId: "m",
      variant: "Max",
      kind: "score",
      unit: "pts",
      direction: "lower",
      protocol: " p ",
      rubric: ["a", "b"],
    },
  ],
  [
    "track.defined",
    {
      trackId: "t",
      metricId: "m",
      variant: "v",
      kind: "reps",
      unit: "u",
      direction: "higher",
      protocol: "",
    },
  ],
  ["track.protocol-revised", { trackId: "t", protocol: "", rubric: ["x"] }],
  ["track.archived", { trackId: "t" }],
  [
    "goal.set",
    { goalId: "g", trackId: "t", target: 0, targetDate: "2028-02-29", baselineResultId: "r" },
  ],
  ["goal.set", { goalId: "g", trackId: "t", target: 100000 }],
  ["goal.target-changed", { goalId: "g", targetDate: null, baselineResultId: null }],
  ["goal.target-changed", { goalId: "g", target: 2.5, targetDate: "2026-12-31" }],
  ["goal.retired", { goalId: "g", reason: "abandoned" }],
  ["goal.voided", { goalId: "g" }],
  [
    "exercise.defined",
    { exerciseId: "e", name: " Plank ", equipment: [], unit: "seconds" },
    { exerciseId: "e", name: "Plank", equipment: [], unit: "seconds" },
  ],
  [
    "exercise.defined",
    {
      exerciseId: "e",
      name: "Row",
      notes: "",
      equipment: [["rings-trx", "low-bar"], ["band"]],
      unit: "reps",
    },
  ],
  ["exercise.unit-set", { exerciseId: "e", unit: "reps" }],
  ["exercise.equipment-set", { exerciseId: "e", equipment: [] }],
  ["exercise.renamed", { exerciseId: "e", name: "Row" }],
  ["exercise.archived", { exerciseId: "e" }],
  ["exercise.restored", { exerciseId: "e" }],
  ["exercise.contribution-set", { exerciseId: "e", trackId: "t", weight: "secondary" }],
  ["exercise.contribution-removed", { exerciseId: "e", trackId: "t" }],
  ["equipment.added", { equipmentId: "q", kind: "kettlebell", name: "KB", loadKg: 12.5 }],
  ["equipment.added", { equipmentId: "q", kind: "wall", name: "Wall" }],
  ["equipment.changed", { equipmentId: "q", name: "KB", loadKg: 500 }],
  ["equipment.removed", { equipmentId: "q" }],
  ["equipment.preset-defined", { presetId: "p", name: "Home", equipmentIds: ["q"] }],
  ["equipment.preset-changed", { presetId: "p", name: "Home", equipmentIds: [] }],
  ["equipment.preset-removed", { presetId: "p" }],
  ["equipment.today-set", { equipmentIds: ["q"], presetId: "p" }],
  ["equipment.today-set", { equipmentIds: [], floorOnly: true }],
  ["schedule.test-cadence-set", { everyWeeks: 4, anchorWeek: "2026-12-07" }],
  ["schedule.test-cadence-set", { everyWeeks: 10, anchorWeek: "2024-01-01" }],
  ["test.day-started", { testDayId: "d", plannedTrackIds: [] }],
  [
    "test.result-recorded",
    {
      resultId: "r",
      trackId: "t",
      testDayId: "d",
      value: 12.5,
      attempts: 10,
      protocolRevision: 1,
      rubricScores: [0, 1, 2],
      notes: "",
    },
  ],
  [
    "test.goal-skipped",
    { testDayId: "d", trackId: "t", reason: " sore " },
    { testDayId: "d", trackId: "t", reason: "sore" },
  ],
  ["test.day-completed", { testDayId: "d" }],
  ["test.day-discarded", { testDayId: "d" }],
  ["test.result-corrected", { resultId: "r", attempts: null, notes: null }],
  ["test.result-corrected", { resultId: "r", value: 0, attempts: 1, rubricScores: [], notes: "n" }],
  ["test.result-voided", { resultId: "r", reason: "  " }, { resultId: "r", reason: "" }],
  ["test.result-voided", { resultId: "r" }],
  ["training.session-started", { sessionId: "s", focusTrackIds: ["t"], timeUnknown: true }],
  ["training.session-started", { sessionId: "s" }],
  ["training.session-focus-set", { sessionId: "s", focusTrackIds: [] }],
  [
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: id, reps: 0, loadKg: -500, rpe: 1, note: "" },
  ],
  [
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: id, seconds: 86400, loadKg: 500, rpe: 10 },
  ],
  ["training.set-logged", { setId: "x", sessionId: "s", exerciseId: id, seconds: 0.1 }],
  ["training.session-finished", { sessionId: "s", notes: "n".repeat(1000) }],
  ["training.session-discarded", { sessionId: "s" }],
  [
    "training.set-corrected",
    { setId: "x", exerciseId: "e", reps: 3, loadKg: null, rpe: null, note: null },
  ],
  ["training.set-corrected", { setId: "x", seconds: 3 }],
  ["training.set-corrected", { setId: "x" }],
  ["training.set-voided", { setId: "x" }],
];

/** Payloads each schema must refuse. */
const refused: [string, EventType, unknown][] = [
  ["an unknown field", "metric.archived", { metricId: "m", extra: 1 }],
  ["a missing field", "metric.renamed", { metricId: "m" }],
  ["a blank name", "metric.renamed", { metricId: "m", name: "   " }],
  ["a long name", "metric.renamed", { metricId: "m", name: "n".repeat(81) }],
  ["a long short name", "metric.defined", { metricId: "m", name: "n", shortName: "s".repeat(25) }],
  ["an empty ID", "metric.archived", { metricId: "" }],
  ["an ID starting with a colon", "metric.archived", { metricId: ":m" }],
  ["an ID with a space", "metric.archived", { metricId: "a b" }],
  ["a long ID", "metric.archived", { metricId: "i".repeat(65) }],
  [
    "an unknown track kind",
    "track.defined",
    {
      trackId: "t",
      metricId: "m",
      variant: "v",
      kind: "time",
      unit: "u",
      direction: "higher",
      protocol: "",
    },
  ],
  ["an empty rubric", "track.protocol-revised", { trackId: "t", protocol: "", rubric: [] }],
  [
    "eleven criteria",
    "track.protocol-revised",
    { trackId: "t", protocol: "", rubric: Array.from({ length: 11 }, () => "c") },
  ],
  ["a blank criterion", "track.protocol-revised", { trackId: "t", protocol: "", rubric: [" "] }],
  ["a long protocol", "track.protocol-revised", { trackId: "t", protocol: "p".repeat(1001) }],
  ["February 31", "goal.set", { goalId: "g", trackId: "t", target: 1, targetDate: "2026-02-31" }],
  [
    "February 29 outside a leap year",
    "goal.set",
    { goalId: "g", trackId: "t", target: 1, targetDate: "2026-02-29" },
  ],
  [
    "a date with a time",
    "goal.set",
    { goalId: "g", trackId: "t", target: 1, targetDate: "2026-12-31T00:00" },
  ],
  ["a short date", "goal.set", { goalId: "g", trackId: "t", target: 1, targetDate: "2026-1-31" }],
  ["a negative target", "goal.set", { goalId: "g", trackId: "t", target: -1 }],
  ["a target above the bound", "goal.set", { goalId: "g", trackId: "t", target: 100001 }],
  ["an infinite target", "goal.set", { goalId: "g", trackId: "t", target: Infinity }],
  ["a target that is not a number", "goal.set", { goalId: "g", trackId: "t", target: Number.NaN }],
  ["an invalid changed date", "goal.target-changed", { goalId: "g", targetDate: "2026-04-31" }],
  ["an unknown retirement", "goal.retired", { goalId: "g", reason: "done" }],
  ["no unit", "exercise.defined", { exerciseId: "e", name: "n", equipment: [] }],
  ["no equipment", "exercise.defined", { exerciseId: "e", name: "n", unit: "reps" }],
  ["an empty equipment group", "exercise.equipment-set", { exerciseId: "e", equipment: [[]] }],
  [
    "an unknown equipment kind",
    "exercise.equipment-set",
    { exerciseId: "e", equipment: [["sofa"]] },
  ],
  [
    "too many groups",
    "exercise.equipment-set",
    { exerciseId: "e", equipment: Array.from({ length: 13 }, () => ["wall"]) },
  ],
  ["an unknown unit", "exercise.unit-set", { exerciseId: "e", unit: "metres" }],
  [
    "an unknown weight",
    "exercise.contribution-set",
    { exerciseId: "e", trackId: "t", weight: "main" },
  ],
  [
    "a weight on a wall",
    "equipment.added",
    { equipmentId: "q", kind: "wall", name: "Wall", loadKg: 5 },
  ],
  [
    "a zero weight",
    "equipment.added",
    { equipmentId: "q", kind: "dumbbell", name: "D", loadKg: 0 },
  ],
  ["a weight over 500 kg", "equipment.changed", { equipmentId: "q", name: "D", loadKg: 500.5 }],
  [
    "too many items",
    "equipment.preset-defined",
    { presetId: "p", name: "n", equipmentIds: Array.from({ length: 101 }, () => "q") },
  ],
  ["floor only with equipment", "equipment.today-set", { equipmentIds: ["q"], floorOnly: true }],
  ["floor only set to false", "equipment.today-set", { equipmentIds: [], floorOnly: false }],
  [
    "a cadence anchor that is not a Monday",
    "schedule.test-cadence-set",
    { everyWeeks: 4, anchorWeek: "2026-12-06" },
  ],
  [
    "a cadence below four weeks",
    "schedule.test-cadence-set",
    { everyWeeks: 3, anchorWeek: "2026-12-07" },
  ],
  [
    "a cadence above ten weeks",
    "schedule.test-cadence-set",
    { everyWeeks: 11, anchorWeek: "2026-12-07" },
  ],
  [
    "a fractional cadence",
    "schedule.test-cadence-set",
    { everyWeeks: 4.5, anchorWeek: "2026-12-07" },
  ],
  [
    "41 planned tracks",
    "test.day-started",
    { testDayId: "d", plannedTrackIds: Array.from({ length: 41 }, () => "t") },
  ],
  [
    "a rubric score of 3",
    "test.result-recorded",
    {
      resultId: "r",
      trackId: "t",
      testDayId: "d",
      value: 1,
      protocolRevision: 1,
      rubricScores: [3],
    },
  ],
  [
    "zero attempts",
    "test.result-recorded",
    { resultId: "r", trackId: "t", testDayId: "d", value: 1, attempts: 0, protocolRevision: 1 },
  ],
  [
    "a revision of zero",
    "test.result-recorded",
    { resultId: "r", trackId: "t", testDayId: "d", value: 1, protocolRevision: 0 },
  ],
  ["a blank skip reason", "test.goal-skipped", { testDayId: "d", trackId: "t", reason: "  " }],
  ["a long void reason", "test.result-voided", { resultId: "r", reason: "r".repeat(201) }],
  [
    "neither reps nor seconds",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e" },
  ],
  [
    "both reps and seconds",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 1, seconds: 1 },
  ],
  [
    "fractional reps",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 1.5 },
  ],
  [
    "too many reps",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 10001 },
  ],
  [
    "infinite seconds",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", seconds: Infinity },
  ],
  [
    "negative seconds",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", seconds: -1 },
  ],
  [
    "a load below -500 kg",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 1, loadKg: -501 },
  ],
  [
    "a fractional RPE",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 1, rpe: 7.5 },
  ],
  [
    "an RPE of zero",
    "training.set-logged",
    { setId: "x", sessionId: "s", exerciseId: "e", reps: 1, rpe: 0 },
  ],
  [
    "a correction with reps and seconds",
    "training.set-corrected",
    { setId: "x", reps: 1, seconds: 1 },
  ],
  ["a correction removing reps", "training.set-corrected", { setId: "x", reps: null }],
  ["time unknown set to false", "training.session-started", { sessionId: "s", timeUnknown: false }],
  ["a payload that is not an object", "goal.voided", "g"],
  ["a null payload", "goal.voided", null],
];

describe("payload schemas", () => {
  it("lists a valid example for every event type", () => {
    expect(new Set(accepted.map(([type]) => type))).toEqual(new Set(Object.keys(payloadSchemas)));
  });

  it.each(accepted)("accepts %s %o", (type, payload, expected = payload) => {
    expect(read(type, payload)).toEqual(expected);
  });

  it.each(refused)("refuses %s", (_name, type, payload) => {
    expect(read(type, payload)).toBe("invalid");
  });

  it("keeps optional fields absent instead of adding them", () => {
    expect(read("goal.set", { goalId: "g", trackId: "t", target: 1 })).toStrictEqual({
      goalId: "g",
      trackId: "t",
      target: 1,
    });
  });

  it("lifts version 1 exercise definitions to version 2", () => {
    expect(read("exercise.defined", { exerciseId: id, name: " Plank " }, 1)).toEqual({
      exerciseId: id,
      name: "Plank",
      equipment: [],
      unit: "seconds",
    });
    expect(
      read("exercise.defined", { exerciseId: "e", name: "Row", equipment: [["band"]] }, 1),
    ).toEqual({
      exerciseId: "e",
      name: "Row",
      equipment: [["band"]],
      unit: "reps",
    });
    expect(read("exercise.defined", { exerciseId: id, name: "Plank", unit: "reps" }, 1)).toEqual({
      exerciseId: id,
      name: "Plank",
      equipment: [],
      unit: "reps",
    });
    expect(read("exercise.defined", { exerciseId: "e", name: "Row", extra: 1 }, 1)).toBe("invalid");
    expect(read("exercise.defined", { exerciseId: "e", name: "Row", unit: "kg" }, 1)).toBe(
      "invalid",
    );
  });
});
