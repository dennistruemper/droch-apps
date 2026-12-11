import { describe, expect, it } from "vitest";
import {
  assertValidDrafts,
  limits,
  presetEvents,
  project,
  stampEvents,
  type EventDraft,
  type Goal,
  type Schedule,
} from "../domain/index.ts";
import {
  addedSetEvents,
  cadenceEvents,
  correctionEvents,
  equipmentItemEvents,
  equipmentPresetEvents,
  exerciseEvents,
  goalEvents,
  sessionEvents,
  setCorrectionEvents,
  testDayDiscardEvents,
  testDayStartEvents,
  todayEquipmentEvents,
  trackArchiveEvents,
  trackEvents,
  trackRenameEvents,
  voidResultEvents,
  type Checked,
  type SetRow,
} from "./forms.ts";

const row = (extra: Partial<SetRow> = {}): SetRow => ({
  key: "a",
  exerciseId: "e1",
  amount: "12",
  load: "",
  rpe: "",
  note: "",
  ...extra,
});

/** "e1" counts reps, "h1" is a timed hold; anything else is unknown. */
const unitOf = (exerciseId: string) =>
  exerciseId === "e1" ? "reps" : exerciseId === "h1" ? "seconds" : null;

describe("past session log", () => {
  const ids = { sessionId: "s", setIds: ["x", "y"] };
  const clock = { time: "18:30:00", offsetMinutes: 60 };

  it("encodes the date and length as the domain times of start and finish", () => {
    const result = sessionEvents(
      {
        date: "2026-12-04",
        minutes: "35",
        rows: [
          row(),
          row({ exerciseId: "h1", amount: "45,5", load: "−10", rpe: "7", note: " band " }),
        ],
      },
      ids,
      clock,
      unitOf,
    );

    expect(result).toEqual({
      ok: true,
      value: [
        {
          // No start time typed: the clock time stands in, and the session says so.
          type: "training.session-started",
          payload: { sessionId: "s", timeUnknown: true },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          type: "training.set-logged",
          payload: { setId: "x", sessionId: "s", exerciseId: "e1", reps: 12 },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          // The exercise decides the unit: a hold records seconds.
          type: "training.set-logged",
          payload: {
            setId: "y",
            sessionId: "s",
            exerciseId: "h1",
            seconds: 45.5,
            loadKg: -10,
            rpe: 7,
            note: "band",
          },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          type: "training.session-finished",
          payload: { sessionId: "s" },
          occurredAt: "2026-12-04T19:05:00.000+01:00",
        },
      ],
    });
  });

  it("uses a typed start time instead of the clock and rejects a malformed one", () => {
    const input = { date: "2026-12-04", time: "07:15", minutes: "20", rows: [row()] };
    const result = sessionEvents(input, ids, clock, unitOf);

    expect(result.ok && result.value.map((event) => [event.occurredAt, event.payload])).toEqual([
      ["2026-12-04T07:15:00.000+01:00", { sessionId: "s" }],
      ["2026-12-04T07:15:00.000+01:00", expect.objectContaining({ setId: "x" })],
      ["2026-12-04T07:35:00.000+01:00", { sessionId: "s" }],
    ]);
    expect(sessionEvents({ ...input, time: "7.15" }, ids, clock, unitOf)).toMatchObject({
      ok: false,
      error: /start time/,
    });
  });

  it.each([
    [{ date: "" }, /Choose a date/],
    [{ minutes: "0" }, /minutes/],
    [{ minutes: "601" }, /minutes/],
    [{ rows: [] }, /at least one set/],
    [{ rows: [row({ amount: "" })] }, /Set 1: enter reps/],
    [{ rows: [row({ amount: "2.5" })] }, /whole numbers/],
    [{ rows: [row({ exerciseId: "" })] }, /Set 1: choose an exercise/],
    [{ rows: [row({ exerciseId: "gone" })] }, /Set 1: choose an exercise/],
    [{ rows: [row(), row({ load: "heavy" })] }, /Set 2: extra load/],
    [{ rows: [row({ amount: "15000" })] }, /reps from 0 to 10000/],
  ])("explains invalid input %#", (change, error) => {
    const result = sessionEvents(
      { date: "2026-12-04", minutes: "30", rows: [row()], ...change },
      ids,
      clock,
      unitOf,
    );

    expect(result.ok ? "" : result.error).toMatch(error);
  });
});

describe("set corrections", () => {
  const set = {
    id: "x",
    amount: { kind: "reps" as const, reps: 8 },
    loadKg: 5,
    rpe: null,
    note: "slow",
  };

  it("emits only changed fields, in the set's own unit, and nothing when unchanged", () => {
    expect(setCorrectionEvents(set, { amount: "8", load: "5", rpe: "", note: "slow" })).toEqual({
      ok: true,
      value: [],
    });
    expect(setCorrectionEvents(set, { amount: "10", load: "", rpe: "7", note: "" })).toEqual({
      ok: true,
      value: [
        {
          type: "training.set-corrected",
          payload: { setId: "x", reps: 10, loadKg: null, rpe: 7, note: null },
        },
      ],
    });
    expect(setCorrectionEvents(set, { amount: "8.5", load: "5", rpe: "", note: "slow" })).toEqual({
      ok: false,
      error: "Reps are whole numbers.",
    });
  });
});

describe("goal editor", () => {
  const goal: Goal = {
    id: "g",
    trackId: "t",
    target: 40,
    targetDate: "2027-03-01",
    baselineResultId: null,
    setOn: "2026-09-01",
    setAt: "0000000000001:0000:phone001",
    status: { kind: "active" },
  };

  it("sets a new goal and emits only changed fields for an existing one", () => {
    expect(
      goalEvents({ trackId: "t", target: "12", targetDate: "", baselineResultId: "" }, null, "new"),
    ).toEqual({
      ok: true,
      value: [{ type: "goal.set", payload: { goalId: "new", trackId: "t", target: 12 } }],
    });
    expect(
      goalEvents(
        { trackId: "t", target: "40", targetDate: "2027-03-01", baselineResultId: "" },
        goal,
        "x",
      ),
    ).toEqual({ ok: true, value: [] });
    expect(
      goalEvents({ trackId: "t", target: "45", targetDate: "", baselineResultId: "r1" }, goal, "x"),
    ).toEqual({
      ok: true,
      value: [
        {
          type: "goal.target-changed",
          payload: { goalId: "g", target: 45, targetDate: null, baselineResultId: "r1" },
        },
      ],
    });
    expect(
      goalEvents({ trackId: "t", target: "", targetDate: "", baselineResultId: "" }, goal, "x").ok,
    ).toBe(false);
  });

  it("limits score targets to 1 to the rubric maximum", () => {
    const track = { kind: "score" as const, rubric: ["a", "b", "c", "d", "e"] };

    const target = (value: string) =>
      goalEvents(
        { trackId: "t", target: value, targetDate: "", baselineResultId: "" },
        null,
        "g",
        track,
      ).ok;

    expect([target("0"), target("1"), target("10"), target("11"), target("2.5")]).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it("takes whole reps of at least one as a reps target", () => {
    const target = (value: string) =>
      goalEvents({ trackId: "t", target: value, targetDate: "", baselineResultId: "" }, null, "g", {
        kind: "reps",
        rubric: null,
      }).ok;

    expect(["0", "1", "25", "2.5", "2,5", "-3", ""].map(target)).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("exercise editor", () => {
  it("defines, renames and changes contributions as separate last-edit-wins facts", () => {
    const seed: EventDraft[] = [
      { type: "exercise.defined", payload: { exerciseId: "e", name: "Dead hangs", equipment: [] } },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "e", trackId: "hang", weight: "primary" },
      },
    ];

    const projection = project([
      ...stampEvents(
        {
          state: { wall: 0, counter: 0 },
          deviceId: "phone001",
          now: 1,
          occurredAt: "2026-12-06T10:00:00Z",
        },
        "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
        [
          {
            type: "track.defined",
            payload: {
              trackId: "hang",
              metricId: "m",
              variant: "standard",
              kind: "duration",
              unit: "s",
              direction: "higher",
              protocol: "",
            },
          },
          {
            type: "track.defined",
            payload: {
              trackId: "pull",
              metricId: "m",
              variant: "standard",
              kind: "reps",
              unit: "reps",
              direction: "higher",
              protocol: "",
            },
          },
          ...seed,
        ],
      ).events,
    ]);

    expect(
      exerciseEvents(projection, {
        exerciseId: "e",
        name: " Active hangs ",
        contributions: new Map([
          ["hang", null],
          ["pull", "secondary"],
        ]),
        equipment: [],
        unit: "reps",
      }),
    ).toEqual({
      ok: true,
      value: [
        { type: "exercise.renamed", payload: { exerciseId: "e", name: "Active hangs" } },
        { type: "exercise.contribution-removed", payload: { exerciseId: "e", trackId: "hang" } },
        {
          type: "exercise.contribution-set",
          payload: { exerciseId: "e", trackId: "pull", weight: "secondary" },
        },
      ],
    });
    expect(
      exerciseEvents(projection, {
        exerciseId: "n",
        name: " ",
        contributions: new Map([["hang", "primary"]]),
        equipment: [],
        unit: "reps",
      }).ok,
    ).toBe(false);
  });
});

const pushUps = "preset:push-up-standard";

/** A log seeded with the presets, stamped on one device. */
function seeded(extra: EventDraft[] = []) {
  return project(
    stampEvents(
      {
        state: { wall: 0, counter: 0 },
        deviceId: "phone001",
        now: 1_800_000_000_000,
        occurredAt: "2026-12-10T09:00:00+01:00",
      },
      "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      [...presetEvents(), ...extra],
    ).events,
  );
}

const presetProjection = seeded();

describe("exercise goals and equipment", () => {
  const plank = "preset:exercise-plank";
  const exercise = presetProjection.exercises.get(plank)!;

  const edit = (contributions: [string, "primary" | "secondary" | null][], equipment = [[]]) =>
    exerciseEvents(presetProjection, {
      exerciseId: plank,
      name: exercise.name,
      contributions: new Map(contributions),
      equipment: equipment.filter((group) => group.length),
      unit: exercise.unit,
    });

  it("refuses an exercise without any linked goal", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Crawl",
        contributions: new Map(),
        equipment: [],
        unit: "reps",
      }),
    ).toEqual({ ok: false, error: "Link at least one goal, as full or half." });

    // Removing the last links is refused; replacing them is fine.
    const linked = [...exercise.contributions.keys()];
    expect(edit(linked.map((trackId) => [trackId, null])).ok).toBe(false);
    expect(
      edit([...linked.map((trackId): [string, null] => [trackId, null]), [pushUps, "primary"]]),
    ).toMatchObject({ ok: true });
  });

  it("stores equipment with the definition and changes it with its own event", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Ring rows",
        contributions: new Map([[pushUps, "secondary"]]),
        equipment: [
          ["rings-trx", "low-bar", "rings-trx"],
          ["low-bar", "rings-trx"],
        ],
        unit: "reps",
      }),
    ).toMatchObject({
      ok: true,
      value: [
        // Repeated kinds and groups collapse; kinds keep the catalogue order.
        { type: "exercise.defined", payload: { equipment: [["low-bar", "rings-trx"]] } },
        { type: "exercise.contribution-set" },
      ],
    });

    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank,
        name: exercise.name,
        contributions: new Map(),
        equipment: [["wall"]],
        unit: exercise.unit,
      }),
    ).toEqual({
      ok: true,
      value: [
        { type: "exercise.equipment-set", payload: { exerciseId: plank, equipment: [["wall"]] } },
      ],
    });

    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank,
        name: exercise.name,
        contributions: new Map(),
        equipment: [["wall"], []],
        unit: exercise.unit,
      }),
    ).toEqual({ ok: false, error: "Equipment 2: choose at least one item, or remove it." });
  });
});

describe("custom goals", () => {
  it("defines a metric and track; score goals need named criteria", () => {
    expect(
      trackEvents({ trackId: "c1", name: " L-sit ", kind: "duration", protocol: "", rubric: [] }),
    ).toMatchObject({
      ok: true,
      value: [
        { type: "metric.defined", payload: { metricId: "c1", name: "L-sit" } },
        { type: "track.defined", payload: { trackId: "c1", kind: "duration", unit: "s" } },
      ],
    });
    expect(
      trackEvents({ trackId: "c2", name: "Bridge", kind: "score", protocol: "", rubric: [" "] }).ok,
    ).toBe(false);

    const score = trackEvents({
      trackId: "c2",
      name: "Bridge",
      kind: "score",
      protocol: "",
      rubric: Array.from({ length: limits.rubricCriteria }, (_, index) => `c${index}`),
    });

    expect(score.ok).toBe(true);
    expect(() => assertValidDrafts(score.ok ? score.value : [])).not.toThrow();
    expect(
      trackEvents({
        trackId: "c2",
        name: "Bridge",
        kind: "score",
        protocol: "",
        rubric: Array.from({ length: limits.rubricCriteria + 1 }, (_, index) => `c${index}`),
      }).ok,
    ).toBe(false);
  });

  it("joins test days at the end of the order only with an active goal", () => {
    const custom = trackEvents({
      trackId: "lsit",
      name: "L-sit",
      kind: "duration",
      protocol: "Parallettes",
      rubric: [],
    });

    const drafts = custom.ok ? custom.value : [];

    const goals: EventDraft[] = [
      { type: "goal.set", payload: { goalId: "g1", trackId: pushUps, target: 40 } },
    ];

    const without = seeded([...drafts, ...goals]);
    expect(without.trackOrder.at(-1)).toBe("lsit");
    expect(testDayStartEvents(without, "2026-12-10", "d")).toMatchObject({
      value: [{ payload: { plannedTrackIds: [pushUps] } }],
    });

    const withGoal = seeded([
      ...drafts,
      ...goals,
      { type: "goal.set", payload: { goalId: "g2", trackId: "lsit", target: 20 } },
    ]);

    expect(testDayStartEvents(withGoal, "2026-12-10", "d")).toMatchObject({
      value: [{ payload: { plannedTrackIds: [pushUps, "lsit"] } }],
    });
  });
});

describe("renaming and archiving goals", () => {
  const custom = trackEvents({
    trackId: "lsit",
    name: "L-sit",
    kind: "duration",
    protocol: "",
    rubric: [],
  });

  const projection = seeded([
    ...(custom.ok ? custom.value : []),
    { type: "goal.set", payload: { goalId: "g", trackId: "lsit", target: 20 } },
  ]);

  it("renames and archives only custom goals", () => {
    expect(trackRenameEvents(projection, pushUps, "Push").ok).toBe(false);
    expect(trackArchiveEvents(projection, pushUps).ok).toBe(false);
    expect(trackRenameEvents(projection, "lsit", " L-sit ")).toEqual({ ok: true, value: [] });
    expect(trackRenameEvents(projection, "lsit", "Tuck L-sit")).toMatchObject({
      ok: true,
      value: [{ type: "metric.renamed", payload: { name: "Tuck L-sit" } }],
    });
  });

  it("retires the active target before archiving, and archives once", () => {
    const archive = trackArchiveEvents(projection, "lsit");
    expect(archive).toEqual({
      ok: true,
      value: [
        { type: "goal.retired", payload: { goalId: "g", reason: "abandoned" } },
        { type: "track.archived", payload: { trackId: "lsit" } },
      ],
    });

    const archived = seeded([
      ...(custom.ok ? custom.value : []),
      { type: "goal.set", payload: { goalId: "g", trackId: "lsit", target: 20 } },
      ...(archive.ok ? archive.value : []),
    ]);

    expect(trackArchiveEvents(archived, "lsit").ok).toBe(false);
    expect(testDayStartEvents(archived, "2026-12-10", "d").ok).toBe(false);
  });
});

describe("equipment forms", () => {
  const items = seeded([
    { type: "equipment.added", payload: { equipmentId: "kb", kind: "kettlebell", name: "KB" } },
    { type: "equipment.added", payload: { equipmentId: "wall", kind: "wall", name: "Wall" } },
  ]);

  it("weighs only kettlebells and dumbbells and fixes the kind once added", () => {
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "wall", name: "Wall", loadKg: "10" }),
    ).toEqual({
      ok: true,
      value: [
        { type: "equipment.added", payload: { equipmentId: "n", kind: "wall", name: "Wall" } },
      ],
    });
    expect(
      equipmentItemEvents(items, { equipmentId: "kb", kind: "wall", name: "KB", loadKg: "12,5" }),
    ).toEqual({
      ok: true,
      value: [
        { type: "equipment.changed", payload: { equipmentId: "kb", name: "KB", loadKg: 12.5 } },
      ],
    });
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "dumbbell", name: "DB", loadKg: "0" })
        .ok,
    ).toBe(false);
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "", name: "Thing", loadKg: "" }).ok,
    ).toBe(false);
  });

  it("keeps presets and today's selection to existing items", () => {
    expect(
      equipmentPresetEvents(items, { presetId: "p", name: "Home", equipmentIds: ["gone"] }).ok,
    ).toBe(false);
    expect(
      equipmentPresetEvents(items, { presetId: "p", name: " Home ", equipmentIds: ["wall", "kb"] }),
    ).toEqual({
      ok: true,
      value: [
        {
          type: "equipment.preset-defined",
          payload: { presetId: "p", name: "Home", equipmentIds: ["kb", "wall"] },
        },
      ],
    });
    // An empty selection clears the filter and never names a preset.
    expect(todayEquipmentEvents(items, { equipmentIds: ["gone"], presetId: "p" })).toEqual({
      ok: true,
      value: [{ type: "equipment.today-set", payload: { equipmentIds: [] } }],
    });
  });
});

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

describe("test day start", () => {
  let state = { wall: 0, counter: 0 };
  let now = 1_800_000_000_000;

  const stamp = (date: string, drafts: EventDraft[]) => {
    now += 1000;

    const stamped = stampEvents(
      { state, deviceId: "phone001", now, occurredAt: `${date}T09:00:00+01:00` },
      "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      drafts,
    );

    state = stamped.state;

    return stamped.events;
  };

  const events = [
    ...stamp("2026-11-01", [
      ...presetEvents(),
      { type: "goal.set", payload: { goalId: "g", trackId: pushUps, target: 40 } },
    ]),
    ...stamp("2026-12-06", [
      { type: "test.day-started", payload: { testDayId: "d1", plannedTrackIds: [pushUps] } },
      {
        type: "test.result-recorded",
        payload: {
          resultId: "r",
          trackId: pushUps,
          testDayId: "d1",
          value: 30,
          protocolRevision: 1,
        },
      },
      { type: "test.day-completed", payload: { testDayId: "d1" } },
    ]),
  ];

  it("refuses a second test day in a satisfied week and an early one", () => {
    // Re-checked at submit time, so a stale button cannot write an early test day.
    expect(testDayStartEvents(project(events), "2026-12-06", "d2")).toEqual({
      ok: false,
      error: "The next test week starts the week of Dec 28.",
    });
    expect(testDayStartEvents(project(events), "2026-12-27", "d2").ok).toBe(false);
  });

  it("starts every active goal from the due week on and never while one is open", () => {
    expect(testDayStartEvents(project(events), "2026-12-28", "d2")).toEqual({
      ok: true,
      value: [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ],
    });

    const open = [
      ...events,
      ...stamp("2026-12-28", [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ]),
    ];

    expect(testDayStartEvents(project(open), "2026-12-29", "d3")).toEqual({
      ok: false,
      error: "A test day is already in progress.",
    });
  });

  it("discards only an unfinished test day, which frees the week for a new one", () => {
    const open = [
      ...events,
      ...stamp("2026-12-28", [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ]),
    ];

    expect(testDayDiscardEvents(project(events), "d1").ok).toBe(false);
    const discard = testDayDiscardEvents(project(open), "d2");
    expect(discard).toEqual({
      ok: true,
      value: [{ type: "test.day-discarded", payload: { testDayId: "d2" } }],
    });

    const discarded = [...open, ...stamp("2026-12-28", discard.ok ? discard.value : [])];
    expect(testDayDiscardEvents(project(discarded), "d2").ok).toBe(false);
    expect(testDayStartEvents(project(discarded), "2026-12-28", "d3").ok).toBe(true);
  });
});

describe("exercise unit", () => {
  const plank = presetProjection.exercises.get("preset:exercise-plank")!;

  it("stores the unit with a new exercise and changes it with its own event", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Hollow hold",
        contributions: new Map([[pushUps, "secondary"]]),
        equipment: [],
        unit: "seconds",
      }),
    ).toMatchObject({ ok: true, value: [{ payload: { unit: "seconds" } }, {}] });

    expect(plank.unit).toBe("seconds");
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank.id,
        name: plank.name,
        contributions: new Map(),
        equipment: [],
        unit: "reps",
      }),
    ).toEqual({
      ok: true,
      value: [{ type: "exercise.unit-set", payload: { exerciseId: plank.id, unit: "reps" } }],
    });
  });
});

describe("adding a set to a finished session", () => {
  const input = { exerciseId: "e1", amount: "8", load: "", rpe: "", note: "" };

  it("logs it at the session's end, so the session keeps its day and length", () => {
    const result = addedSetEvents(
      input,
      "reps",
      { id: "s1", finishedAt: "2026-12-08T19:10:00+01:00" },
      "set-9",
    );

    expect(result).toEqual({
      ok: true,
      value: [
        {
          type: "training.set-logged",
          payload: { setId: "set-9", sessionId: "s1", exerciseId: "e1", reps: 8 },
          occurredAt: "2026-12-08T19:10:00+01:00",
        },
      ],
    });
    assertValidDrafts(result.ok ? result.value : []);
  });

  it("checks the set like Save set and refuses a running session", () => {
    expect(
      addedSetEvents(
        { ...input, amount: "" },
        "reps",
        { id: "s1", finishedAt: "2026-12-08T19:10:00+01:00" },
        "x",
        "Set 4: ",
      ),
    ).toEqual({ ok: false, error: "Set 4: enter reps from 0 to 10000." });
    expect(addedSetEvents(input, "reps", { id: "s1", finishedAt: null }, "x").ok).toBe(false);
  });
});
