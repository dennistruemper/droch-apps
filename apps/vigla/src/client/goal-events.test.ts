import { describe, expect, it } from "vitest";
import { assertValidDrafts, limits, type EventDraft, type Goal } from "../domain/index.ts";
import { goalEvents, trackArchiveEvents, trackEvents, trackRenameEvents } from "./goal-events.ts";
import { testDayStartEvents } from "./test-day-events.ts";
import { pushUps, seeded } from "./form-test-fixtures.ts";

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
