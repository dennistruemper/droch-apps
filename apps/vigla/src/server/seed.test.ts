import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import {
  missingPresetEvents,
  openSession,
  project,
  schedule,
  testDayStart,
  weeklyReport,
  weekStart,
  type Projection,
} from "../domain/index.ts";
import { createEventStore } from "./store.ts";
import { createTestSeeder, scenarioEvents, type TestScenarioId } from "./seed.ts";

const userId = randomUUID();
const hour = 3600000;

/** A Berlin-local noon on a date, as an instant (both offsets are within an hour). */
const noon = (date: string) => Date.parse(`${date}T11:00:00Z`);

function seeded(scenario: TestScenarioId, now: number) {
  return project(scenarioEvents(scenario, { userId, deviceId: "seedtest01", now }));
}

/** A week before a DST change, the week of the year change and an ordinary week. */
const weeks = ["2026-03-23", "2026-10-19", "2026-12-28", "2027-06-07"];

const days = weeks.flatMap((monday) =>
  Array.from({ length: 7 }, (_, offset) =>
    new Date(Date.parse(`${monday}T00:00:00Z`) + offset * 24 * hour).toISOString().slice(0, 10),
  ),
);

function expectComplete(projection: Projection) {
  expect(projection.orphans).toEqual([]);
  expect(projection.unknown).toEqual([]);
  // The client would add nothing after the first sync.
  expect(missingPresetEvents(projection)).toEqual([]);
}

describe("Vigla test scenarios", () => {
  it.each(days)("test-week is due with a test day available on %s", (today) => {
    const projection = seeded("test-week", noon(today));
    const state = schedule(projection, today);

    expectComplete(projection);
    expect(state.status.kind).toBe("due");
    expect(state.weeks.map((week) => week.state)).toEqual(["done", "done", "open"]);
    expect(testDayStart(projection, today)).toEqual({ ok: true });

    const retired = [...projection.goals.values()].filter(
      (goal) => goal.status.kind === "retired" && goal.status.reason === "reached",
    );

    expect(retired).toHaveLength(1);
    expect(projection.sessions.size).toBeGreaterThan(20);
  });

  it.each(days)("overdue has a missed week and is overdue on %s", (today) => {
    const projection = seeded("overdue", noon(today));
    const state = schedule(projection, today);

    expectComplete(projection);
    expect(state.status.kind).toBe("overdue");
    expect(state.weeks.map((week) => week.state)).toEqual(["done", "done", "missed", "open"]);
    expect(testDayStart(projection, today)).toEqual({ ok: true });
  });

  it.each(days)("running-session has a fresh session with sets on %s", (today) => {
    // Just after midnight in Berlin (either offset), where the session began yesterday.
    for (const now of [noon(today), Date.parse(`${today}T00:05:00+01:00`)]) {
      const projection = seeded("running-session", now);
      const open = openSession(projection, now);

      expectComplete(projection);
      expect(open).toMatchObject({
        stale: false,
        session: { focusTrackIds: ["preset:push-up-standard", "preset:max-hang"] },
      });
      expect(open?.sets).toHaveLength(3);
    }
  });

  it.each(days)("weekly-email had a test day and one session last week on %s", (today) => {
    const projection = seeded("weekly-email", noon(today));
    const report = weeklyReport(projection, weekStart(today));

    expectComplete(projection);
    expect(report.status).toMatchObject({ kind: "next", weeksUntil: 3 });
    expect(report.lastWeek).toMatchObject({ sessions: 1, sets: 10 });
    expect(report.weekBefore.sessions).toBe(3);
    expect(report.averageWeeks).toBe(8);
    expect(report.results).toHaveLength(7);
    expect(report.goals.filter((goal) => goal.lastTrained)).not.toHaveLength(0);
  });

  // Instants where the UTC date differs from the Berlin date, or the offset changes.
  it.each([
    ["Sunday 23:30, winter", "2026-12-13T22:30:00Z", "2026-12-13"],
    ["Monday 00:30, winter", "2026-12-13T23:30:00Z", "2026-12-14"],
    ["Sunday 23:30, summer", "2027-06-06T21:30:00Z", "2027-06-06"],
    ["Monday 00:30, summer", "2027-06-06T22:30:00Z", "2027-06-07"],
    ["the night clocks go forward", "2027-03-28T01:30:00Z", "2027-03-28"],
    ["the night clocks go back", "2026-10-25T01:30:00Z", "2026-10-25"],
  ])("anchors to the Berlin week on %s", (_, instant, today) => {
    const now = Date.parse(instant);
    const events = scenarioEvents("test-week", { userId, deviceId: "seedtest01", now });
    const firstTestDay = events.find((event) => event.type === "test.day-started")!;
    const monday = new Date(Date.parse(`${today}T00:00:00Z`));

    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) - 8 * 7 + 1);

    // Eight weeks before the Berlin week, on Tuesday.
    expect(firstTestDay.occurredAt.slice(0, 10)).toBe(monday.toISOString().slice(0, 10));
    expect(schedule(project(events), today).status.kind).toBe("due");
    expect(events.every((event) => Number(event.id.slice(0, 13)) < now)).toBe(true);
  });

  it("keeps every event in the past and in HLC order", () => {
    const now = noon("2026-12-14");
    const events = scenarioEvents("test-week", { userId, deviceId: "seedtest01", now });
    const ids = events.map((event) => event.id);

    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(events.every((event) => Number(event.id.slice(0, 13)) < now)).toBe(true);
  });

  it("writes a scenario through the event store, twice for two accounts", () => {
    const root = mkdtempSync(join(tmpdir(), "vigla-seed-"));
    migrateDatabase(root, "vigla", resolve("migrations/vigla"));
    const connection = connectDatabase(root, "vigla");
    let device = 0;

    try {
      const seed = createTestSeeder(connection.db, {
        now: () => noon("2026-12-16"),
        deviceId: () => `seeddevice${++device}`,
      });

      const first = randomUUID();
      const second = randomUUID();
      const count = seed("overdue", first);

      expect(seed("overdue", second)).toBe(count);

      const store = createEventStore(connection.db);

      expect(store.pull(first, 0, 10000).events).toHaveLength(count);
      expect(store.pull(second, 0, 10000).events).toHaveLength(count);
    } finally {
      connection.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("throws instead of writing a partial scenario when the store refuses events", () => {
    const root = mkdtempSync(join(tmpdir(), "vigla-seed-"));
    migrateDatabase(root, "vigla", resolve("migrations/vigla"));
    const connection = connectDatabase(root, "vigla");

    try {
      // The same device ID for two accounts collides on HLC event IDs.
      const seed = createTestSeeder(connection.db, {
        now: () => noon("2026-12-16"),
        deviceId: () => "seedsamedevice",
      });

      seed("test-week", randomUUID());
      expect(() => seed("test-week", randomUUID())).toThrow(/refused/);
    } finally {
      connection.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
