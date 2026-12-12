import { describe, expect, it } from "vitest";
import { readPayload, stampEvents, type DomainEvent, type EventDraft } from "./events.ts";
import { presetEvents } from "./presets.ts";
import { project } from "./projection.ts";
import {
  addDays,
  baselineCandidates,
  cadenceAnchor,
  countedTestDays,
  goalSummary,
  goalTable,
  openTestDay,
  resultChange,
  schedule,
  testDayStart,
  testDayStanding,
  trackName,
  trainingDistribution,
} from "./progress.ts";

/** Preset goals without the preset exercises, so distributions show only test exercises. */
const trackPresets = () => presetEvents().filter((draft) => !draft.type.startsWith("exercise."));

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
    ...trackPresets(),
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
    expect(pushRow?.change).toEqual({
      kind: "delta",
      value: 8,
      adjacent: true,
      since: "2026-10-11",
    });
    expect(pushRow?.baseline?.value).toBe(22);
    expect(pushRow?.cells.map((cell) => cell.kind)).toEqual(["result", "result", "result"]);
    // Skipped on the previous test day: the change is since the last recorded result,
    // which is not the previous test day, so it is dated.
    expect(hangRow?.change).toEqual({
      kind: "delta",
      value: -3,
      since: "2026-09-13",
      adjacent: false,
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

  it("offers only recorded results of counted test days as a baseline", () => {
    const { events, write } = history();
    // A test day in progress, later discarded, and an extra one outside a due week.
    write("2026-12-06", [
      { type: "test.day-started", payload: { testDayId: "dec", plannedTrackIds: [pushUps] } },
      {
        type: "test.result-recorded",
        payload: {
          resultId: "dec-push",
          trackId: pushUps,
          testDayId: "dec",
          value: 41,
          protocolRevision: 1,
        },
      },
    ]);
    const unfinished = project(events);

    expect(baselineCandidates(unfinished, pushUps).map((entry) => entry.result.id)).toEqual([
      "sep-preset:push-up-standard",
      "oct-preset:push-up-standard",
      "nov-preset:push-up-standard",
    ]);
    write("2026-12-06", [{ type: "test.day-discarded", payload: { testDayId: "dec" } }]);
    testDay(write, "extra", "2026-11-10", [[pushUps, 39]]);
    write("2026-11-10", [
      {
        type: "test.result-voided",
        payload: { resultId: "oct-preset:push-up-standard" },
      },
    ]);

    // Voided results and skipped entries never qualify.
    expect(baselineCandidates(project(events), pushUps).map((entry) => entry.result.id)).toEqual([
      "sep-preset:push-up-standard",
      "nov-preset:push-up-standard",
    ]);
    expect(baselineCandidates(project(events), pullUps).map((entry) => entry.day.id)).toEqual([
      "sep",
      "oct",
    ]);
  });

  it("falls back to the first counted result after the goal when the chosen one stops counting", () => {
    const { events, write } = history();

    const choose = (resultId: string) =>
      write("2026-11-20", [
        { type: "goal.target-changed", payload: { goalId: "g1", baselineResultId: resultId } },
      ]);

    const summary = () => {
      const projection = project(events);

      return goalSummary(projection, projection.goals.get("g1")!)!;
    };

    choose("oct-preset:push-up-standard");
    expect(summary()).toMatchObject({ baseline: { value: 30 }, baselineChange: null });

    write("2026-11-21", [
      { type: "test.result-voided", payload: { resultId: "oct-preset:push-up-standard" } },
    ]);
    expect(summary()).toMatchObject({
      baseline: { value: 22 },
      baselineChange: { resultId: "oct-preset:push-up-standard", reason: "voided" },
    });

    // A result on a test day in progress counts only once the day is completed.
    write("2026-12-06", [
      { type: "test.day-started", payload: { testDayId: "dec", plannedTrackIds: [pushUps] } },
      {
        type: "test.result-recorded",
        payload: {
          resultId: "dec-push",
          trackId: pushUps,
          testDayId: "dec",
          value: 41,
          protocolRevision: 1,
        },
      },
    ]);
    choose("dec-push");
    expect(summary().baselineChange?.reason).toBe("unfinished");
    write("2026-12-06", [{ type: "test.day-discarded", payload: { testDayId: "dec" } }]);
    expect(summary()).toMatchObject({
      baseline: { value: 22 },
      baselineChange: { reason: "discarded" },
    });

    testDay(write, "extra", "2026-11-10", [[pushUps, 39]]);
    choose("extra-preset:push-up-standard");
    expect(summary().baselineChange?.reason).toBe("extra");

    // Replaced on its own day by a skip.
    choose("nov-preset:push-up-standard");
    expect(summary().baselineChange).toBeNull();
    write("2026-11-22", [
      { type: "test.goal-skipped", payload: { testDayId: "nov", trackId: pushUps, reason: "x" } },
    ]);
    expect(summary().baselineChange?.reason).toBe("replaced");

    choose("someone-elses");
    expect(summary().baselineChange?.reason).toBe("unknown");
  });

  it("has no baseline when nothing counts after a goal whose chosen baseline stopped counting", () => {
    const { events, write } = history();
    write("2026-11-20", [
      { type: "goal.retired", payload: { goalId: "g1", reason: "reached" } },
      {
        type: "goal.set",
        payload: {
          goalId: "g4",
          trackId: pushUps,
          target: 50,
          baselineResultId: "nov-preset:push-up-standard",
        },
      },
      { type: "test.result-voided", payload: { resultId: "nov-preset:push-up-standard" } },
    ]);
    const projection = project(events);

    expect(goalSummary(projection, projection.goals.get("g4")!)).toMatchObject({
      baseline: null,
      baselineChange: { reason: "voided" },
    });
  });

  it("starts with a first result and no change", () => {
    const { events, write } = log();
    write("2026-09-01", [
      ...trackPresets(),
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

const status = (events: readonly DomainEvent[], today: string) =>
  schedule(project(events), today).status;

const canStart = (events: readonly DomainEvent[], today: string) =>
  testDayStart(project(events), today);

describe("counted test days", () => {
  it("builds progress from counted test days only and labels extra and open ones", () => {
    const { events, write } = history();
    // An early test day from an older client and one still in progress.
    testDay(write, "early", "2026-11-26", [[pushUps, 50]]);
    write("2026-12-01", [
      { type: "test.day-started", payload: { testDayId: "open", plannedTrackIds: [pushUps] } },
    ]);
    const projection = project(events);
    const counted = new Map(countedTestDays(projection).map((day) => [day.id, day.date]));

    expect([...counted.keys()]).toEqual(["sep", "oct", "nov"]);
    expect(goalTable(projection).days.map((day) => day.id)).toEqual(["sep", "oct", "nov"]);
    expect(goalTable(projection).rows[2]?.latest?.value).toBe(38);
    expect(testDayStanding(projection.testDays.get("early")!, counted)).toBe("extra");
    expect(testDayStanding(projection.testDays.get("open")!, counted)).toBe("in-progress");
    expect(testDayStanding(projection.testDays.get("nov")!, counted)).toBe("counted");
  });

  it("compares a result with the last recorded one and says when that is not the previous day", () => {
    const { events, write } = history();
    write("2026-12-01", [
      { type: "test.day-started", payload: { testDayId: "dec", plannedTrackIds: [pullUps] } },
    ]);
    const projection = project(events);
    const nov = projection.testDays.get("nov")!;

    // Push-ups were recorded on the previous test day; the hang was skipped there.
    expect(resultChange(projection, pushUps, nov, 38)).toEqual({
      kind: "delta",
      value: 8,
      since: "2026-10-11",
      adjacent: true,
    });
    expect(resultChange(projection, hang, nov, 35)).toMatchObject({
      value: -3,
      since: "2026-09-13",
      adjacent: false,
    });
    expect(resultChange(projection, hang, projection.testDays.get("sep")!, 38)).toEqual({
      kind: "first",
    });
    // The test day in progress: pull-ups were skipped in November, so October counts.
    expect(resultChange(projection, pullUps, projection.testDays.get("dec")!, 9)).toMatchObject({
      value: 2,
      since: "2026-10-11",
      adjacent: false,
    });
  });

  it("frees the week of a discarded test day and drops its results, in any order", () => {
    const { events, write } = history();
    testDay(write, "dec", "2026-12-01", [[pushUps, 45]]);
    write("2026-12-01", [{ type: "test.day-discarded", payload: { testDayId: "dec" } }]);
    write("2026-12-02", [
      { type: "test.day-started", payload: { testDayId: "dec-2", plannedTrackIds: [pushUps] } },
      { type: "test.day-discarded", payload: { testDayId: "dec-2" } },
    ]);

    for (const order of [events, [...events].reverse()]) {
      const projection = project(order);
      expect(schedule(projection, "2026-12-03").status).toEqual({
        kind: "due",
        week: "2026-11-30",
      });
      expect(openTestDay(projection)).toBeNull();
      expect(goalTable(projection).rows[2]?.latest?.value).toBe(38);
    }
  });
});

describe("test schedule", () => {
  it("is due this week before the first test day", () => {
    expect(schedule(project([]), "2026-12-10")).toMatchObject({
      everyWeeks: 4,
      since: null,
      status: { kind: "due", week: "2026-12-07" },
      weeks: [],
    });
    expect(canStart([], "2026-12-10")).toEqual({ ok: true });
  });

  it("repeats every 4 ISO weeks from the week of the first test day", () => {
    // Test days on Sundays 2026-09-13, 10-11 and 11-08: weeks 0, 4 and 8.
    const { events } = history();
    expect(schedule(project(events), "2026-11-20")).toMatchObject({
      since: "2026-09-07",
      lastTestDate: "2026-11-08",
      status: { kind: "next", week: "2026-11-30", weeksUntil: 2 },
      weeks: [
        { week: "2026-09-07", state: "done", testDayId: "sep" },
        { week: "2026-10-05", state: "done", testDayId: "oct" },
        { week: "2026-11-02", state: "done", testDayId: "nov" },
      ],
    });
    expect(status(events, "2026-12-06")).toEqual({ kind: "due", week: "2026-11-30" });
    expect(status(events, "2026-12-09")).toEqual({ kind: "overdue", since: "2026-11-30" });
  });

  it("never offers an early test day and does not count one that arrives anyway", () => {
    const { events, write } = history();
    // Thursday of the week before the test week of 2026-11-30.
    expect(canStart(events, "2026-11-26")).toEqual({
      ok: false,
      reason: "not-due",
      nextWeek: "2026-11-30",
    });

    // An early test day from an older client counts for nothing; the due week stays open.
    testDay(write, "early", "2026-11-26", [[pushUps, 39]]);
    const result = schedule(project(events), "2026-12-01");
    expect(result.status).toEqual({ kind: "due", week: "2026-11-30" });
    expect(result.weeks.slice(2)).toEqual([
      { week: "2026-11-02", state: "done", testDayId: "nov" },
      { week: "2026-11-30", state: "open" },
    ]);
    expect(result.counted.has("early")).toBe(false);
  });

  it("counts exactly one test day in the due week and offers no second one", () => {
    const { events, write } = history();
    testDay(write, "dec", "2026-12-06", [[pushUps, 39]]);
    expect(status(events, "2026-12-06")).toEqual({
      kind: "next",
      week: "2026-12-28",
      weeksUntil: 4,
    });
    expect(canStart(events, "2026-12-06")).toMatchObject({ ok: false, reason: "not-due" });

    // A second test day in the same week, synced from another device, is the later
    // one by HLC: it stays in the history but the first one counts for the week.
    testDay(write, "dec-again", "2026-12-01", [[pushUps, 40]]);
    const reordered = [...events].reverse();

    for (const log of [events, reordered]) {
      const result = schedule(project(log), "2026-12-07");
      expect(result.status).toEqual({ kind: "next", week: "2026-12-28", weeksUntil: 3 });
      expect([...result.counted]).toEqual([
        ["sep", "2026-09-07"],
        ["oct", "2026-10-05"],
        ["nov", "2026-11-02"],
        ["dec", "2026-11-30"],
      ]);
    }
  });

  it("lets a late test day count for the missed due week without moving the grid", () => {
    const { events, write } = history();
    // Ill in the test week of 2026-11-30; the test day the week after counts for it.
    expect(canStart(events, "2026-12-09")).toEqual({ ok: true });
    testDay(write, "dec", "2026-12-09", [[pushUps, 39]]);
    const result = schedule(project(events), "2026-12-10");
    expect(result.status).toEqual({ kind: "next", week: "2026-12-28", weeksUntil: 3 });
    expect(result.weeks.at(-1)).toEqual({ week: "2026-11-30", state: "done", testDayId: "dec" });
  });

  it("catches up only on the most recent of several missed due weeks", () => {
    const { events, write } = history();
    expect(status(events, "2027-01-06")).toEqual({ kind: "overdue", since: "2026-12-28" });

    testDay(write, "jan", "2027-01-06", [[pushUps, 39]]);
    const result = schedule(project(events), "2027-01-06");
    expect(result.status).toEqual({ kind: "next", week: "2027-01-25", weeksUntil: 3 });
    expect(result.weeks.slice(3)).toEqual([
      { week: "2026-11-30", state: "missed" },
      { week: "2026-12-28", state: "done", testDayId: "jan" },
    ]);
  });

  it("offers no start while a test day is open", () => {
    const { events, write } = log();
    write("2026-12-07", [
      { type: "test.day-started", payload: { testDayId: "open", plannedTrackIds: [] } },
    ]);
    expect(canStart(events, "2026-12-07")).toEqual({ ok: false, reason: "open" });
  });

  it("honours an explicit cadence of 4 to 10 weeks and its anchor week", () => {
    const { events, write } = log();
    write("2026-11-28", [
      { type: "schedule.test-cadence-set", payload: { everyWeeks: 6, anchorWeek: "2026-11-30" } },
    ]);
    expect(schedule(project(events), "2026-11-28")).toMatchObject({
      everyWeeks: 6,
      since: "2026-11-23",
      status: { kind: "next", week: "2026-11-30", weeksUntil: 1 },
    });
    testDay(write, "first", "2026-12-02", [[pushUps, 20]]);
    expect(status(events, "2026-12-02")).toEqual({
      kind: "next",
      week: "2027-01-11",
      weeksUntil: 6,
    });

    const cadence = (everyWeeks: number, anchorWeek = "2026-11-30") =>
      readPayload("schedule.test-cadence-set", 1, { everyWeeks, anchorWeek }).ok;

    expect([3, 4, 10, 11].map((weeks) => cadence(weeks))).toEqual([false, true, true, false]);
    expect(cadence(4, "2026-12-01")).toBe(false);
  });
});

describe("cadence changes", () => {
  /** Change the cadence on a date the way the Manage form does. */
  function change(
    write: ReturnType<typeof log>["write"],
    events: DomainEvent[],
    date: string,
    everyWeeks: number,
  ) {
    const anchorWeek = cadenceAnchor(schedule(project(events), date), everyWeeks, date);
    write(date, [{ type: "schedule.test-cadence-set", payload: { everyWeeks, anchorWeek } }]);
  }

  it("keeps past due weeks and counted test days when 4 weeks become 6", () => {
    const { events, write } = history();
    const before = schedule(project(events), "2026-11-10");
    change(write, events, "2026-11-10", 6);

    for (const log of [events, [...events].reverse()]) {
      const after = schedule(project(log), "2026-11-10");
      expect(after.weeks).toEqual(before.weeks);
      expect([...after.counted]).toEqual([...before.counted]);
      // Six weeks after the last counted test week, 2026-11-02.
      expect(after).toMatchObject({
        everyWeeks: 6,
        since: "2026-11-09",
        status: { kind: "next", week: "2026-12-14", weeksUntil: 5 },
      });
    }

    // The old grid's week of 2026-11-30 is no longer a test week.
    expect(schedule(project(events), "2026-12-02")).toMatchObject({
      status: { kind: "next", week: "2026-12-14", weeksUntil: 2 },
      weeks: before.weeks,
    });
    testDay(write, "dec", "2026-12-15", [[pushUps, 39]]);
    expect(schedule(project(events), "2026-12-16")).toMatchObject({
      status: { kind: "next", week: "2027-01-25", weeksUntil: 6 },
      weeks: [...before.weeks, { week: "2026-12-14", state: "done", testDayId: "dec" }],
    });
  });

  it("keeps a test day of the change week counted for that week", () => {
    const { events, write } = history();
    testDay(write, "dec", "2026-12-02", [[pushUps, 39]]);
    change(write, events, "2026-12-03", 6);
    const result = schedule(project(events), "2026-12-03");
    expect(result.status).toEqual({ kind: "next", week: "2027-01-11", weeksUntil: 6 });
    expect(result.counted.get("dec")).toBe("2026-11-30");
    expect(result.weeks.at(-1)).toEqual({ week: "2026-11-30", state: "done", testDayId: "dec" });
  });

  it("detects missed weeks on both sides of a change", () => {
    const { events, write } = history();
    expect(status(events, "2026-12-09")).toEqual({ kind: "overdue", since: "2026-11-30" });
    // Changed while overdue: the old missed week stays missed and this week is due.
    change(write, events, "2026-12-09", 6);
    expect(schedule(project(events), "2026-12-09")).toMatchObject({
      status: { kind: "due", week: "2026-12-07" },
      weeks: [
        { week: "2026-09-07", state: "done", testDayId: "sep" },
        { week: "2026-10-05", state: "done", testDayId: "oct" },
        { week: "2026-11-02", state: "done", testDayId: "nov" },
        { week: "2026-11-30", state: "missed" },
        { week: "2026-12-07", state: "open" },
      ],
    });

    // Six weeks later both the old and the new grid's missed weeks show.
    const later = schedule(project(events), "2027-01-27");
    expect(later.status).toEqual({ kind: "overdue", since: "2027-01-18" });
    expect(later.weeks.slice(3)).toEqual([
      { week: "2026-11-30", state: "missed" },
      { week: "2026-12-07", state: "missed" },
      { week: "2027-01-18", state: "open" },
    ]);
  });

  it("lets a late test day count right after a change, only for the latest due week", () => {
    // Changed while overdue: a test day the same week counts for this week, not 2026-11-30.
    const overdue = history();
    change(overdue.write, overdue.events, "2026-12-09", 6);
    testDay(overdue.write, "dec", "2026-12-10", [[pushUps, 39]]);
    const caughtUp = schedule(project(overdue.events), "2026-12-10");
    expect(caughtUp.status).toEqual({ kind: "next", week: "2027-01-18", weeksUntil: 6 });
    expect(caughtUp.weeks.slice(3)).toEqual([
      { week: "2026-11-30", state: "missed" },
      { week: "2026-12-07", state: "done", testDayId: "dec" },
    ]);

    // The new grid's first test week passes without a test; the week after still counts.
    const { events, write } = history();
    change(write, events, "2026-11-10", 6);
    expect(canStart(events, "2026-12-02")).toEqual({
      ok: false,
      reason: "not-due",
      nextWeek: "2026-12-14",
    });
    expect(canStart(events, "2026-12-22")).toEqual({ ok: true });
    testDay(write, "late", "2026-12-22", [[pushUps, 39]]);
    const late = schedule(project(events), "2026-12-22");
    expect(late.status).toEqual({ kind: "next", week: "2027-01-25", weeksUntil: 5 });
    expect(late.counted.get("late")).toBe("2026-12-14");
  });

  it("applies the latest change by HLC from its own week onward", () => {
    const { events, write } = history();
    change(write, events, "2026-11-10", 6);
    change(write, events, "2026-11-11", 8);
    expect(schedule(project(events), "2026-11-11")).toMatchObject({
      everyWeeks: 8,
      since: "2026-11-09",
      status: { kind: "next", week: "2026-12-28", weeksUntil: 7 },
    });
  });
});

describe("training distribution", () => {
  it("weights primary sets 1 and secondary 0.5 within the last 28 days only", () => {
    const { events, write } = history();
    write("2026-11-01", [
      {
        type: "exercise.defined",
        payload: { exerciseId: "dead-hang", name: "Dead hangs", equipment: [], unit: "reps" },
      },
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
        full: 2,
        half: 0,
        exercises: [{ id: "dead-hang", name: "Dead hangs", weight: "primary", sets: 2 }],
      },
      {
        // A set that pays half onto a goal counts 0.5, and the row says so.
        trackId: pullUps,
        weighted: 1,
        full: 0,
        half: 2,
        exercises: [{ id: "dead-hang", name: "Dead hangs", weight: "secondary", sets: 2 }],
      },
      // Exercises not trained in the window are not listed.
      { trackId: pushUps, weighted: 0, full: 0, half: 0, exercises: [] },
    ]);
  });
});
