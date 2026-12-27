/**
 * Golden examples of every stored event format Vigla ever wrote: one or more
 * payloads per `(type, version)` and envelope variants. Devices and the server keep
 * these events forever, and an offline device can push them long after a newer
 * build shipped, so every example must stay readable by the current code.
 *
 * Append-only: never edit or remove an example. Add examples for every new type,
 * version or enum value (the golden tests fail until they exist). The data is plain
 * on purpose and imports nothing, so a schema change cannot silently change it.
 */

export type GoldenPayload = {
  type: string;
  version: number;
  label: string;
  payload: unknown;
};

const max = (length: number, letter = "x") => letter.repeat(length);

/** A 64-character ID, the longest `idSchema` accepts. */
const longId = `A${"b".repeat(62)}9`;

const presetExercise = "preset:exercise-dead-hang";

const allEquipmentKinds = [
  "wall",
  "pull-up-bar",
  "low-bar",
  "rings-trx",
  "box-bench-chair",
  "kettlebell",
  "dumbbell",
  "band",
  "heel-wedge",
  "dip-bars",
  "towel",
  "door-frame",
];

/** Twelve groups of twelve kinds: the largest equipment requirement. */
const largestRequirement = allEquipmentKinds.map(() => allEquipmentKinds);
const hundredIds = Array.from({ length: 100 }, (_, index) => `item-${index}`);
const fortyIds = Array.from({ length: 40 }, (_, index) => `track-${index}`);
const tenCriteria = Array.from({ length: 10 }, (_, index) => `${index + 1}. ${max(75)}`);

export const goldenPayloads: readonly GoldenPayload[] = [
  // Metrics
  {
    type: "metric.defined",
    version: 1,
    label: "minimal",
    payload: { metricId: "m1", name: "Push-ups" },
  },
  {
    type: "metric.defined",
    version: 1,
    label: "all fields at their maximum length",
    payload: { metricId: longId, name: max(80, "ü"), shortName: max(24) },
  },
  {
    type: "metric.renamed",
    version: 1,
    label: "renamed",
    payload: { metricId: "m1", name: "Knee push-ups 💪" },
  },
  { type: "metric.archived", version: 1, label: "archived", payload: { metricId: "m1" } },

  // Tracks
  {
    type: "track.defined",
    version: 1,
    label: "reps, without a rubric",
    payload: {
      trackId: "t-reps",
      metricId: "m1",
      variant: "standard",
      kind: "reps",
      unit: "reps",
      direction: "higher",
      protocol: "",
    },
  },
  {
    type: "track.defined",
    version: 1,
    label: "duration, lower is better",
    payload: {
      trackId: "t-duration",
      metricId: "m1",
      variant: "incline 40 cm",
      kind: "duration",
      unit: "s",
      direction: "lower",
      protocol: max(1000),
    },
  },
  {
    type: "track.defined",
    version: 1,
    label: "score with the largest rubric",
    payload: {
      trackId: "t-score",
      metricId: "m1",
      variant: max(60),
      kind: "score",
      unit: max(12),
      direction: "higher",
      protocol: "Five criteria",
      rubric: tenCriteria,
    },
  },
  {
    type: "track.protocol-revised",
    version: 1,
    label: "without a rubric",
    payload: { trackId: "t-reps", protocol: "Chest to fist" },
  },
  {
    type: "track.protocol-revised",
    version: 1,
    label: "with a rubric",
    payload: { trackId: "t-score", protocol: "", rubric: ["Heels down"] },
  },
  { type: "track.archived", version: 1, label: "archived", payload: { trackId: "t-reps" } },

  // Goals
  {
    type: "goal.set",
    version: 1,
    label: "minimal",
    payload: { goalId: "g1", trackId: "t-reps", target: 0 },
  },
  {
    type: "goal.set",
    version: 1,
    label: "all fields, largest target",
    payload: {
      goalId: "g2",
      trackId: "t-duration",
      target: 100000,
      targetDate: "2027-06-30",
      baselineResultId: "r1",
    },
  },
  {
    type: "goal.target-changed",
    version: 1,
    label: "target only",
    payload: { goalId: "g1", target: 12.5 },
  },
  {
    type: "goal.target-changed",
    version: 1,
    label: "cleared date and baseline",
    payload: { goalId: "g1", targetDate: null, baselineResultId: null },
  },
  {
    type: "goal.target-changed",
    version: 1,
    label: "all fields set",
    payload: { goalId: "g1", target: 40, targetDate: "2027-01-31", baselineResultId: "r1" },
  },
  {
    type: "goal.retired",
    version: 1,
    label: "reached",
    payload: { goalId: "g1", reason: "reached" },
  },
  {
    type: "goal.retired",
    version: 1,
    label: "abandoned",
    payload: { goalId: "g2", reason: "abandoned" },
  },
  { type: "goal.voided", version: 1, label: "voided", payload: { goalId: "g2" } },

  // Exercises
  {
    type: "exercise.defined",
    version: 1,
    label: "before equipment and units: a user's own exercise",
    payload: { exerciseId: "own-crawl", name: "Bear crawl" },
  },
  {
    type: "exercise.defined",
    version: 1,
    label: "before units: a timed preset",
    payload: { exerciseId: presetExercise, name: "Dead hang", equipment: [["pull-up-bar"]] },
  },
  {
    type: "exercise.defined",
    version: 1,
    label: "with seconds and notes",
    payload: {
      exerciseId: "own-hold",
      name: "Hollow hold",
      notes: "Lower back down",
      equipment: [],
      unit: "seconds",
    },
  },
  {
    type: "exercise.defined",
    version: 1,
    label: "a preset with an explicit reps unit",
    payload: { exerciseId: "preset:exercise-plank", name: "Plank", equipment: [], unit: "reps" },
  },
  {
    type: "exercise.defined",
    version: 2,
    label: "reps, floor only",
    payload: { exerciseId: "own-squat", name: "Squats", equipment: [], unit: "reps" },
  },
  {
    type: "exercise.defined",
    version: 2,
    label: "seconds, every field at its maximum",
    payload: {
      exerciseId: longId,
      name: max(80),
      notes: max(1000),
      equipment: largestRequirement,
      unit: "seconds",
    },
  },
  {
    type: "exercise.unit-set",
    version: 1,
    label: "seconds",
    payload: { exerciseId: "own-squat", unit: "seconds" },
  },
  {
    type: "exercise.unit-set",
    version: 1,
    label: "reps",
    payload: { exerciseId: "own-squat", unit: "reps" },
  },
  {
    type: "exercise.equipment-set",
    version: 1,
    label: "floor only",
    payload: { exerciseId: "own-squat", equipment: [] },
  },
  {
    type: "exercise.equipment-set",
    version: 1,
    label: "every kind",
    payload: { exerciseId: "own-squat", equipment: [allEquipmentKinds] },
  },
  {
    type: "exercise.renamed",
    version: 1,
    label: "renamed",
    payload: { exerciseId: "own-squat", name: "Air squats" },
  },
  {
    type: "exercise.archived",
    version: 1,
    label: "archived",
    payload: { exerciseId: "own-squat" },
  },
  {
    type: "exercise.restored",
    version: 1,
    label: "restored",
    payload: { exerciseId: "own-squat" },
  },
  {
    type: "exercise.contribution-set",
    version: 1,
    label: "primary",
    payload: { exerciseId: "own-squat", trackId: "t-reps", weight: "primary" },
  },
  {
    type: "exercise.contribution-set",
    version: 1,
    label: "secondary",
    payload: { exerciseId: "own-squat", trackId: "t-duration", weight: "secondary" },
  },
  {
    type: "exercise.contribution-removed",
    version: 1,
    label: "removed",
    payload: { exerciseId: "own-squat", trackId: "t-duration" },
  },

  // Equipment
  {
    type: "equipment.added",
    version: 1,
    label: "without a weight",
    payload: { equipmentId: "bar", kind: "pull-up-bar", name: "Door bar" },
  },
  {
    type: "equipment.added",
    version: 1,
    label: "kettlebell with the largest weight",
    payload: { equipmentId: "kb", kind: "kettlebell", name: "Kettlebell", loadKg: 500 },
  },
  {
    type: "equipment.added",
    version: 1,
    label: "dumbbell with a fractional weight",
    payload: { equipmentId: "db", kind: "dumbbell", name: max(80), loadKg: 2.5 },
  },
  ...allEquipmentKinds.map((kind): GoldenPayload => ({
    type: "equipment.added",
    version: 1,
    label: `kind ${kind}`,
    payload: { equipmentId: `kind-${kind}`, kind, name: kind },
  })),
  {
    type: "equipment.changed",
    version: 1,
    label: "without a weight",
    payload: { equipmentId: "bar", name: "Garage bar" },
  },
  {
    type: "equipment.changed",
    version: 1,
    label: "with a weight",
    payload: { equipmentId: "kb", name: "Kettlebell 16", loadKg: 16 },
  },
  { type: "equipment.removed", version: 1, label: "removed", payload: { equipmentId: "db" } },
  {
    type: "equipment.preset-defined",
    version: 1,
    label: "empty",
    payload: { presetId: "p-home", name: "Home", equipmentIds: [] },
  },
  {
    type: "equipment.preset-defined",
    version: 1,
    label: "largest",
    payload: { presetId: "p-gym", name: "Gym", equipmentIds: hundredIds },
  },
  {
    type: "equipment.preset-changed",
    version: 1,
    label: "changed",
    payload: { presetId: "p-home", name: "Park", equipmentIds: ["bar", "kb"] },
  },
  {
    type: "equipment.preset-removed",
    version: 1,
    label: "removed",
    payload: { presetId: "p-gym" },
  },
  {
    type: "equipment.today-set",
    version: 1,
    label: "cleared",
    payload: { equipmentIds: [] },
  },
  {
    type: "equipment.today-set",
    version: 1,
    label: "a preset's items",
    payload: { equipmentIds: ["bar", "kb"], presetId: "p-home" },
  },
  {
    type: "equipment.today-set",
    version: 1,
    label: "floor only",
    payload: { equipmentIds: [], floorOnly: true },
  },
  {
    type: "equipment.today-set",
    version: 1,
    label: "the most items",
    payload: { equipmentIds: hundredIds },
  },

  // Schedule
  {
    type: "schedule.test-cadence-set",
    version: 1,
    label: "shortest cadence",
    payload: { everyWeeks: 4, anchorWeek: "2026-12-07" },
  },
  {
    type: "schedule.test-cadence-set",
    version: 1,
    label: "longest cadence",
    payload: { everyWeeks: 10, anchorWeek: "2027-01-04" },
  },

  // Weekly email
  { type: "mail.weekly-set", version: 1, label: "switched on", payload: { enabled: true } },
  { type: "mail.weekly-set", version: 1, label: "switched off", payload: { enabled: false } },
  { type: "mail.last-week-requested", version: 1, label: "requested", payload: {} },

  // Test days
  {
    type: "test.day-started",
    version: 1,
    label: "nothing planned",
    payload: { testDayId: "d1", plannedTrackIds: [] },
  },
  {
    type: "test.day-started",
    version: 1,
    label: "the most planned tracks",
    payload: { testDayId: "d2", plannedTrackIds: fortyIds },
  },
  {
    type: "test.result-recorded",
    version: 1,
    label: "minimal",
    payload: { resultId: "r1", trackId: "t-reps", testDayId: "d1", value: 0, protocolRevision: 1 },
  },
  {
    type: "test.result-recorded",
    version: 1,
    label: "all fields at their maximum",
    payload: {
      resultId: "r2",
      trackId: "t-score",
      testDayId: "d1",
      value: 100000,
      attempts: 10,
      protocolRevision: 10000,
      rubricScores: [0, 1, 2, 0, 1, 2, 0, 1, 2, 2],
      notes: max(1000),
    },
  },
  {
    type: "test.result-recorded",
    version: 1,
    label: "a fractional duration",
    payload: {
      resultId: "r3",
      trackId: "t-duration",
      testDayId: "d1",
      value: 42.7,
      attempts: 1,
      protocolRevision: 2,
      rubricScores: [],
    },
  },
  {
    type: "test.goal-skipped",
    version: 1,
    label: "a suggested reason",
    payload: { testDayId: "d1", trackId: "t-duration", reason: "knee sore" },
  },
  {
    type: "test.goal-skipped",
    version: 1,
    label: "the longest reason",
    payload: { testDayId: "d1", trackId: "t-reps", reason: max(200) },
  },
  { type: "test.day-completed", version: 1, label: "completed", payload: { testDayId: "d1" } },
  { type: "test.day-discarded", version: 1, label: "discarded", payload: { testDayId: "d2" } },
  {
    type: "test.result-corrected",
    version: 1,
    label: "value only",
    payload: { resultId: "r1", value: 12 },
  },
  {
    type: "test.result-corrected",
    version: 1,
    label: "cleared attempts and notes",
    payload: { resultId: "r2", attempts: null, notes: null },
  },
  {
    type: "test.result-corrected",
    version: 1,
    label: "all fields",
    payload: { resultId: "r2", value: 7, attempts: 3, rubricScores: [2, 2, 1], notes: "Better" },
  },
  {
    type: "test.result-voided",
    version: 1,
    label: "without a reason",
    payload: { resultId: "r3" },
  },
  {
    type: "test.result-voided",
    version: 1,
    label: "with the longest reason",
    payload: { resultId: "r2", reason: max(200) },
  },

  // Training
  {
    type: "training.session-started",
    version: 1,
    label: "minimal",
    payload: { sessionId: "s1" },
  },
  {
    type: "training.session-started",
    version: 1,
    label: "with focus and without a clock time",
    payload: { sessionId: "s2", focusTrackIds: fortyIds, timeUnknown: true },
  },
  {
    type: "training.session-focus-set",
    version: 1,
    label: "cleared",
    payload: { sessionId: "s1", focusTrackIds: [] },
  },
  {
    type: "training.session-focus-set",
    version: 1,
    label: "focused",
    payload: { sessionId: "s1", focusTrackIds: ["t-reps"] },
  },
  {
    type: "training.set-logged",
    version: 1,
    label: "reps only",
    payload: { setId: "set1", sessionId: "s1", exerciseId: "own-squat", reps: 0 },
  },
  {
    type: "training.set-logged",
    version: 1,
    label: "reps with every optional field at its maximum",
    payload: {
      setId: "set2",
      sessionId: "s1",
      exerciseId: "own-squat",
      reps: 10000,
      loadKg: 500,
      rpe: 10,
      note: max(1000),
    },
  },
  {
    type: "training.set-logged",
    version: 1,
    label: "seconds with assistance and the lowest effort",
    payload: {
      setId: "set3",
      sessionId: "s1",
      exerciseId: presetExercise,
      seconds: 86400,
      loadKg: -500,
      rpe: 1,
    },
  },
  {
    type: "training.set-logged",
    version: 1,
    label: "fractional seconds",
    payload: { setId: "set4", sessionId: "s1", exerciseId: presetExercise, seconds: 12.3 },
  },
  {
    type: "training.session-finished",
    version: 1,
    label: "without notes",
    payload: { sessionId: "s1" },
  },
  {
    type: "training.session-finished",
    version: 1,
    label: "with notes",
    payload: { sessionId: "s2", notes: max(1000) },
  },
  {
    type: "training.session-discarded",
    version: 1,
    label: "discarded",
    payload: { sessionId: "s2" },
  },
  {
    type: "training.set-corrected",
    version: 1,
    label: "reps only",
    payload: { setId: "set1", reps: 9 },
  },
  {
    type: "training.set-corrected",
    version: 1,
    label: "seconds, another exercise and cleared optional fields",
    payload: {
      setId: "set2",
      exerciseId: presetExercise,
      seconds: 30,
      loadKg: null,
      rpe: null,
      note: null,
    },
  },
  {
    type: "training.set-corrected",
    version: 1,
    label: "optional fields set without an amount",
    payload: { setId: "set3", loadKg: -10, rpe: 8, note: "Felt easy" },
  },
  { type: "training.set-voided", version: 1, label: "voided", payload: { setId: "set4" } },
];

/** Envelope variants every reader must accept. The payload is a valid `metric.archived`. */
export const goldenEnvelopes: readonly { label: string; envelope: Record<string, unknown> }[] = [
  {
    label: "UTC time without milliseconds",
    envelope: {
      id: "1800000000000:0000:phone001",
      type: "metric.archived",
      version: 1,
      actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      occurredAt: "2027-01-15T08:00:00Z",
      payload: { metricId: "m1" },
    },
  },
  {
    label: "local offset with milliseconds",
    envelope: {
      id: "1800000000001:0001:phone001",
      type: "metric.archived",
      version: 1,
      actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      occurredAt: "2027-01-15T09:00:00.123+01:00",
      payload: { metricId: "m1" },
    },
  },
  {
    label: "negative offset with minutes and no seconds",
    envelope: {
      id: "1800000000002:9999:abcdefghijklmnopqrstuvwxyz012345",
      type: "metric.archived",
      version: 1,
      actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      occurredAt: "2027-01-14T21:30-09:30",
      payload: { metricId: "m1" },
    },
  },
  {
    label: "a recovered set's device ID",
    envelope: {
      id: "1800000000003:0042:recovered0123456789abcdef0123456",
      type: "metric.archived",
      version: 1,
      actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      occurredAt: "2027-01-15T09:00:00+00:00",
      payload: { metricId: "m1" },
    },
  },
];
