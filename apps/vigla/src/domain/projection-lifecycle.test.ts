import { describe, expect, it } from "vitest";
import { stampEvents, type EventDraft } from "./events.ts";
import { presetEvents } from "./presets.ts";
import { trainingDistribution } from "./progress.ts";
import { project } from "./projection.ts";
import { openSession } from "./training.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";
const hang = "preset:max-hang";
const form = "preset:deep-squat-form";

/** Stamp drafts in order on one device; each batch is one second later. */
function log(...batches: EventDraft[][]) {
  let state = { wall: 0, counter: 0 };
  let now = 1_800_000_000_000;

  return batches.flatMap((drafts) => {
    now += 1000;

    const stamped = stampEvents(
      { state, deviceId: "phone001", now, occurredAt: "2026-12-06T10:00:00+01:00" },
      actorId,
      drafts,
    );

    state = stamped.state;

    return stamped.events;
  });
}

const testDay: EventDraft[] = [
  { type: "test.day-started", payload: { testDayId: "d1", plannedTrackIds: [hang, form] } },
  {
    type: "test.result-recorded",
    payload: {
      resultId: "r-hang",
      trackId: hang,
      testDayId: "d1",
      value: 40,
      attempts: 2,
      protocolRevision: 1,
      notes: "chalk",
    },
  },
];

describe("projection lifecycles", () => {
  it("renames and archives metrics, tracks and exercises without losing other fields", () => {
    const projection = project(
      log(
        presetEvents(),
        [
          { type: "metric.renamed", payload: { metricId: "preset:hang", name: "Dead hang" } },
          { type: "metric.archived", payload: { metricId: "preset:push-up" } },
          { type: "track.archived", payload: { trackId: "preset:push-up-standard" } },
          {
            type: "track.protocol-revised",
            payload: { trackId: hang, protocol: "Pronated grip, full hang." },
          },
          {
            type: "track.protocol-revised",
            payload: { trackId: form, protocol: "Same", rubric: ["Heels", "Depth"] },
          },
          {
            type: "exercise.defined",
            payload: {
              exerciseId: "e1",
              name: "Rows",
              notes: "rings",
              equipment: [],
              unit: "reps",
            },
          },
          {
            type: "exercise.contribution-set",
            payload: { exerciseId: "e1", trackId: hang, weight: "secondary" },
          },
          {
            type: "exercise.contribution-set",
            payload: { exerciseId: "e1", trackId: form, weight: "primary" },
          },
        ],
        [
          { type: "exercise.renamed", payload: { exerciseId: "e1", name: "Ring rows" } },
          { type: "exercise.contribution-removed", payload: { exerciseId: "e1", trackId: form } },
          // A repeated definition changes nothing: not the name, notes, archive flag or contributions.
          { type: "exercise.archived", payload: { exerciseId: "e1" } },
          {
            type: "exercise.defined",
            payload: { exerciseId: "e1", name: "Inverted rows", equipment: [], unit: "reps" },
          },
          // A repeated metric definition changes nothing; renames are explicit events.
          { type: "metric.defined", payload: { metricId: "preset:push-up", name: "Push-up" } },
          {
            type: "schedule.test-cadence-set",
            payload: { everyWeeks: 6, anchorWeek: "2026-11-30" },
          },
        ],
      ),
    );

    expect(projection.metrics.get("preset:hang")?.name).toBe("Dead hang");
    expect(projection.metrics.get("preset:push-up")).toMatchObject({
      name: "Max push-ups",
      shortName: "Push-ups",
      archived: true,
    });
    expect(projection.tracks.get("preset:push-up-standard")?.archived).toBe(true);
    expect(projection.tracks.get(hang)).toMatchObject({
      revision: 2,
      protocol: "Pronated grip, full hang.",
    });
    expect(projection.tracks.get(hang)?.revisions.map((entry) => entry.revision)).toEqual([1, 2]);
    // A revision without a rubric keeps the previous one.
    expect(projection.tracks.get(form)?.rubric).toEqual(["Heels", "Depth"]);
    expect(projection.exercises.get("e1")).toMatchObject({
      name: "Ring rows",
      notes: "rings",
      archived: true,
    });
    expect([...projection.exercises.get("e1")!.contributions]).toEqual([[hang, "secondary"]]);
    expect(projection.cadenceChanges).toMatchObject([{ everyWeeks: 6, anchorWeek: "2026-11-30" }]);
    expect(projection.orphans).toEqual([]);
  });

  it("changes, voids and replaces goals field by field", () => {
    const projection = project(
      log(
        presetEvents(),
        testDay,
        [
          { type: "goal.set", payload: { goalId: "g1", trackId: hang, target: 60 } },
          { type: "goal.set", payload: { goalId: "g2", trackId: form, target: 8 } },
        ],
        [
          {
            type: "goal.target-changed",
            payload: { goalId: "g1", targetDate: "2027-03-01", baselineResultId: "r-hang" },
          },
          { type: "goal.target-changed", payload: { goalId: "g1", target: 75 } },
          { type: "goal.voided", payload: { goalId: "g2" } },
        ],
      ),
    );

    expect(projection.goals.get("g1")).toMatchObject({
      target: 75,
      targetDate: "2027-03-01",
      baselineResultId: "r-hang",
      status: { kind: "active" },
    });
    expect(projection.goals.get("g2")?.status).toEqual({ kind: "voided" });
  });

  it("keeps the corrected fields of a result and only the history after a void", () => {
    const projection = project(
      log(
        presetEvents(),
        testDay,
        [
          { type: "test.result-corrected", payload: { resultId: "r-hang", attempts: null } },
          { type: "test.result-corrected", payload: { resultId: "r-hang", notes: null } },
        ],
        [
          { type: "test.result-voided", payload: { resultId: "r-hang" } },
          { type: "test.result-corrected", payload: { resultId: "r-hang", value: 99 } },
        ],
      ),
    );

    const result = projection.results.get("r-hang")!;

    expect(result).toMatchObject({ value: 40, attempts: null, notes: null });
    expect(result.voided).toEqual({ reason: null });
    expect(result.history.map((version) => version.value)).toEqual([40, 40, 40, 99]);
  });

  it("logs, corrects and voids training sets", () => {
    const projection = project(
      log(
        presetEvents(),
        [
          {
            type: "exercise.defined",
            payload: { exerciseId: "e1", name: "Rows", equipment: [], unit: "reps" },
          },
          {
            type: "exercise.defined",
            payload: { exerciseId: "e2", name: "Hangs", equipment: [], unit: "reps" },
          },
          { type: "training.session-started", payload: { sessionId: "s1" } },
          {
            type: "training.set-logged",
            payload: { setId: "a", sessionId: "s1", exerciseId: "e1", reps: 8, loadKg: 5, rpe: 7 },
          },
          {
            type: "training.set-logged",
            payload: { setId: "b", sessionId: "s1", exerciseId: "e2", seconds: 30, note: "easy" },
          },
          { type: "training.session-finished", payload: { sessionId: "s1", notes: "Good" } },
        ],
        [
          {
            type: "training.set-corrected",
            payload: { setId: "a", seconds: 20, loadKg: null, exerciseId: "e2" },
          },
          { type: "training.set-corrected", payload: { setId: "b", reps: 5, rpe: 6, note: null } },
          { type: "training.set-voided", payload: { setId: "b" } },
          // A void wins over a later correction.
          { type: "training.set-corrected", payload: { setId: "b", reps: 9 } },
        ],
      ),
    );

    expect(projection.sessions.get("s1")).toMatchObject({
      notes: "Good",
      setIds: ["a", "b"],
      finishedAt: "2026-12-06T10:00:00+01:00",
    });
    expect(projection.sets.get("a")).toMatchObject({
      exerciseId: "e2",
      amount: { kind: "seconds", seconds: 20 },
      loadKg: null,
      rpe: 7,
      edited: true,
      date: "2026-12-06",
    });
    expect(projection.sets.get("b")).toMatchObject({
      amount: { kind: "reps", reps: 5 },
      rpe: 6,
      note: null,
      voided: true,
    });
  });

  it.each([0, 2, 5])("discards a session regardless of discard position %i", (discardAt) => {
    const exerciseId = "preset:exercise-dead-hang";

    const discarded: EventDraft[] = [
      { type: "training.session-started", payload: { sessionId: "discarded" } },
      {
        type: "training.set-logged",
        payload: { sessionId: "discarded", exerciseId, setId: "first", seconds: 15 },
      },
      {
        type: "training.set-logged",
        payload: { sessionId: "discarded", exerciseId, setId: "offline", seconds: 20 },
      },
      { type: "training.set-corrected", payload: { setId: "offline", seconds: 30 } },
      { type: "training.session-finished", payload: { sessionId: "discarded" } },
    ];

    discarded.splice(discardAt, 0, {
      type: "training.session-discarded",
      payload: { sessionId: "discarded" },
    });

    const events = log(
      presetEvents(),
      [{ type: "goal.set", payload: { goalId: "g1", trackId: hang, target: 60 } }],
      discarded,
      [
        { type: "training.session-started", payload: { sessionId: "kept" } },
        {
          type: "training.set-logged",
          payload: { sessionId: "kept", exerciseId, setId: "other", seconds: 10 },
        },
        // Finish-at-start is also a valid older session with a saved set.
        { type: "training.session-finished", payload: { sessionId: "kept" } },
      ],
    );

    const projection = project(events.toReversed());

    expect([...projection.sessions.keys()]).toEqual(["kept"]);
    expect([...projection.sets.keys()]).toEqual(["other"]);
    expect(projection.orphans).toEqual([]);
    expect(trainingDistribution(projection, "2026-12-06").rows).toMatchObject([
      { trackId: hang, full: 1, weighted: 1 },
    ]);
  });

  it("ignores an unfinished discarded session when choosing what to continue", () => {
    const projection = project(
      log(
        [
          { type: "training.session-started", payload: { sessionId: "keep-running" } },
          { type: "training.session-started", payload: { sessionId: "discarded" } },
          { type: "training.session-discarded", payload: { sessionId: "discarded" } },
        ],
        [
          {
            type: "training.set-logged",
            payload: { sessionId: "discarded", exerciseId: "e1", setId: "offline", reps: 8 },
          },
        ],
      ),
    );

    expect(openSession(projection, Date.parse("2026-12-06T10:01:00+01:00"))?.session.id).toBe(
      "keep-running",
    );
    expect(projection.sets.has("offline")).toBe(false);
  });

  it("keeps events for unknown or duplicate entities as orphans", () => {
    const orphans: EventDraft[] = [
      { type: "metric.renamed", payload: { metricId: "nope", name: "X" } },
      { type: "metric.archived", payload: { metricId: "nope" } },
      { type: "track.protocol-revised", payload: { trackId: "nope", protocol: "X" } },
      { type: "track.archived", payload: { trackId: "nope" } },
      { type: "goal.set", payload: { goalId: "g9", trackId: "nope", target: 1 } },
      { type: "goal.set", payload: { goalId: "g1", trackId: hang, target: 99 } },
      { type: "goal.target-changed", payload: { goalId: "nope", target: 1 } },
      { type: "goal.voided", payload: { goalId: "nope" } },
      { type: "exercise.renamed", payload: { exerciseId: "nope", name: "X" } },
      { type: "exercise.archived", payload: { exerciseId: "nope" } },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "nope", trackId: hang, weight: "primary" },
      },
      { type: "test.day-started", payload: { testDayId: "d1", plannedTrackIds: [] } },
      {
        type: "test.result-recorded",
        payload: {
          resultId: "r-hang",
          trackId: hang,
          testDayId: "d1",
          value: 1,
          protocolRevision: 1,
        },
      },
      { type: "test.day-completed", payload: { testDayId: "nope" } },
      { type: "test.result-corrected", payload: { resultId: "nope", value: 1 } },
      { type: "test.result-voided", payload: { resultId: "nope" } },
      { type: "training.session-started", payload: { sessionId: "s1" } },
      {
        type: "training.set-logged",
        payload: { setId: "x", sessionId: "nope", exerciseId: "e1", reps: 1 },
      },
      { type: "training.session-finished", payload: { sessionId: "nope" } },
      { type: "training.set-corrected", payload: { setId: "nope", reps: 1 } },
      { type: "training.set-voided", payload: { setId: "nope" } },
    ];

    const projection = project(
      log(
        presetEvents(),
        testDay,
        [
          { type: "goal.set", payload: { goalId: "g1", trackId: hang, target: 60 } },
          { type: "training.session-started", payload: { sessionId: "s1" } },
        ],
        orphans,
      ),
    );

    expect(projection.orphans.map((event) => event.type)).toEqual(
      orphans.map((draft) => draft.type),
    );
    expect(projection.goals.get("g1")?.target).toBe(60);
    expect(projection.results.get("r-hang")?.value).toBe(40);
  });
});
