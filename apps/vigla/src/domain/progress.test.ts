import { describe, expect, it } from "vitest";
import { stampEvents, type DomainEvent, type EventDraft } from "./events.ts";
import { presetEvents } from "./presets.ts";
import { project } from "./projection.ts";
import { addDays, goalTable, schedule, trackName, trainingDistribution } from "./progress.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";
const pushUps = "preset:push-up-standard";
const hang = "preset:max-hang";
const pullUps = "preset:pull-up-standard";

function log() {
  let state = { wall: 0, counter: 0 };
  let now = 1_800_000_000_000;
  const events: DomainEvent[] = [];

  const write = (date: string, drafts: EventDraft[]) => {
    now += 1000;

    const stamped = stampEvents(
      { state, deviceId: "phone001", now, occurredAt: `${date}T09:00:00+01:00` },
      actorId,
      drafts,
    );

    state = stamped.state;
    events.push(...stamped.events);
  };

  return { events, write };
}

function testDay(
  write: ReturnType<typeof log>["write"],
  id: string,
  date: string,
  entries: [string, number | string][],
) {
  write(date, [
    {
      type: "test.day-started",
      payload: { testDayId: id, plannedTrackIds: entries.map(([t]) => t) },
    },
    ...entries.map(([trackId, value]): EventDraft =>
      typeof value === "number"
        ? {
            type: "test.result-recorded",
            payload: {
              resultId: `${id}-${trackId}`,
              trackId,
              testDayId: id,
              value,
              protocolRevision: 1,
            },
          }
        : { type: "test.goal-skipped", payload: { testDayId: id, trackId, reason: value } },
    ),
    { type: "test.day-completed", payload: { testDayId: id } },
  ]);
}

function history() {
  const { events, write } = log();
  write("2026-09-01", [
    ...presetEvents(),
    {
      type: "goal.set",
      payload: { goalId: "g1", trackId: pushUps, target: 40, targetDate: "2027-03-01" },
    },
    { type: "goal.set", payload: { goalId: "g2", trackId: hang, target: 60 } },
    { type: "goal.set", payload: { goalId: "g3", trackId: pullUps, target: 12 } },
  ]);
  testDay(write, "sep", "2026-09-13", [
    [hang, 38],
    [pullUps, 6],
    [pushUps, 22],
  ]);
  testDay(write, "oct", "2026-10-11", [
    [hang, "knee sore"],
    [pullUps, 7],
    [pushUps, 30],
  ]);
  testDay(write, "nov", "2026-11-08", [
    [hang, 35],
    [pullUps, "no bar"],
    [pushUps, 38],
  ]);

  return { events, write };
}

describe("goal progress", () => {
  it("shows each goal in test order with per-day cells and its change since the previous test", () => {
    const table = goalTable(project(history().events));
    expect(table.days.map((day) => day.date)).toEqual(["2026-09-13", "2026-10-11", "2026-11-08"]);
    expect(table.rows.map((row) => row.short)).toEqual(["Hang", "Pull-ups", "Push-ups"]);

    const [hangRow, pullRow, pushRow] = table.rows;
    expect(pushRow?.change).toEqual({ kind: "delta", value: 8, since: "2026-10-11" });
    expect(pushRow?.baseline?.value).toBe(22);
    expect(pushRow?.cells.map((cell) => cell.kind)).toEqual(["result", "result", "result"]);
    expect(hangRow?.change).toEqual({
      kind: "previous-skipped",
      reason: "knee sore",
      date: "2026-10-11",
      sinceBaseline: -3,
    });
    expect(pullRow?.change).toEqual({ kind: "latest-skipped", reason: "no bar" });
    expect(pullRow?.latest?.value).toBe(7);
  });

  it("uses the first test after a goal as baseline unless one is chosen", () => {
    const { events, write } = history();
    write("2026-11-20", [
      { type: "goal.retired", payload: { goalId: "g1", reason: "reached" } },
      { type: "goal.set", payload: { goalId: "g4", trackId: pushUps, target: 50 } },
    ]);

    expect(goalTable(project(events)).rows[2]).toMatchObject({
      baseline: null,
      change: { kind: "delta" },
    });
    write("2026-11-21", [
      {
        type: "goal.target-changed",
        payload: { goalId: "g4", baselineResultId: "nov-preset:push-up-standard" },
      },
    ]);
    expect(goalTable(project(events)).rows[2]?.baseline?.value).toBe(38);
  });

  it("starts with a first result and no change", () => {
    const { events, write } = log();
    write("2026-09-01", [
      ...presetEvents(),
      { type: "goal.set", payload: { goalId: "g1", trackId: pushUps, target: 40 } },
    ]);
    testDay(write, "first", "2026-09-13", [[pushUps, 20]]);
    expect(goalTable(project(events)).rows[0]?.change).toEqual({ kind: "first" });
  });

  it("names variants as their own tracks", () => {
    const { events, write } = history();
    write("2026-07-01", [
      {
        type: "track.defined",
        payload: {
          trackId: "incline",
          metricId: "preset:push-up",
          variant: "incline 40 cm",
          kind: "reps",
          unit: "reps",
          direction: "higher",
          protocol: "Hands on a 40 cm box.",
        },
      },
    ]);
    const projection = project(events);
    expect(trackName(projection, "incline")).toEqual({
      name: "Max push-ups, incline 40 cm",
      short: "Push-ups, incline 40 cm",
    });
    expect(projection.trackOrder.at(-1)).toBe("incline");
  });
});

describe("test schedule", () => {
  it("is due immediately before the first test day", () => {
    expect(schedule(project([]), "2026-12-06")).toMatchObject({
      nextDue: "2026-12-06",
      daysUntil: 0,
    });
  });

  it("repeats every 28 days from the first test day and reports overdue days", () => {
    const projection = project(history().events);
    expect(schedule(projection, "2026-11-20")).toMatchObject({
      anchorDate: "2026-09-13",
      lastTestDate: "2026-11-08",
      nextDue: "2026-12-06",
      daysUntil: 16,
    });
    expect(schedule(projection, "2026-12-09").daysUntil).toBe(-3);
  });

  it("keeps the anchor cadence after a late test day and honours an explicit cadence", () => {
    const { events, write } = history();
    testDay(write, "dec", "2026-12-09", [[pushUps, 39]]);
    expect(schedule(project(events), "2026-12-10").nextDue).toBe("2027-01-03");
    write("2026-12-10", [
      { type: "schedule.test-cadence-set", payload: { everyDays: 14, anchorDate: "2026-12-14" } },
    ]);
    expect(schedule(project(events), "2026-12-10")).toMatchObject({
      nextDue: "2026-12-14",
      everyDays: 14,
    });
  });
});

describe("training distribution", () => {
  it("weights primary sets 1 and secondary 0.5 within the last 28 days only", () => {
    const { events, write } = history();
    write("2026-11-01", [
      { type: "exercise.defined", payload: { exerciseId: "dead-hang", name: "Dead hangs" } },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "dead-hang", trackId: hang, weight: "primary" },
      },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "dead-hang", trackId: pullUps, weight: "secondary" },
      },
    ]);

    const session = (id: string, date: string, sets: number) =>
      write(date, [
        { type: "training.session-started", payload: { sessionId: id } },
        ...Array.from({ length: sets }, (_, index): EventDraft => ({
          type: "training.set-logged",
          payload: { setId: `${id}-${index}`, sessionId: id, exerciseId: "dead-hang", seconds: 30 },
        })),
      ]);

    const today = "2026-12-06";
    session("edge-in", addDays(today, -27), 2);
    session("edge-out", addDays(today, -28), 5);
    session("today", today, 1);
    write(today, [{ type: "training.set-voided", payload: { setId: "today-0" } }]);
    session("future", addDays(today, 1), 4);

    const distribution = trainingDistribution(project(events), today);
    expect(distribution.from).toBe("2026-11-09");
    expect(distribution.rows).toEqual([
      {
        trackId: hang,
        weighted: 2,
        exercises: [{ id: "dead-hang", name: "Dead hangs", weight: "primary" }],
      },
      {
        trackId: pullUps,
        weighted: 1,
        exercises: [{ id: "dead-hang", name: "Dead hangs", weight: "secondary" }],
      },
      { trackId: pushUps, weighted: 0, exercises: [] },
    ]);
  });
});
