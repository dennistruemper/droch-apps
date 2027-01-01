import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { statisticsDays } from "@repo/nombroj/contracts";
import { createUseRecorder, createVisitRecorder, type PageLoad } from "./index.ts";
import { objections, usage, visitors } from "./schema.ts";
import { createStatisticsStore } from "./store.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function database() {
  const root = mkdtempSync(join(tmpdir(), "analytics-"));

  migrateDatabase(root, "analytics", resolve("migrations/analytics"));
  const connection = connectDatabase(root, "analytics");

  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });

  return connection.db;
}

const apps = [
  { id: "vortoj", title: "Vortoj" },
  { id: "poker", title: "Scrum poker" },
];

const visit = (
  overrides: Partial<Parameters<ReturnType<typeof createStatisticsStore>["record"]>[0]>,
) => ({
  app: "vortoj",
  path: "/vortoj/",
  referrer: null,
  device: "desktop" as const,
  identity: "203.0.113.7\nBrowser",
  ...overrides,
});

describe("statistics store", () => {
  it("counts each visitor once per app and day, and every view", () => {
    let time = Date.parse("2026-12-14T10:00:00Z");
    const store = createStatisticsStore(database(), { now: () => time });

    store.record(visit({ referrer: "search.example" }));
    store.record(visit({ path: "/vortoj/room/:id" }));
    store.record(visit({ identity: "198.51.100.1\nPhone", device: "mobile" }));
    store.record(visit({ app: "poker", path: "/poker/" }));
    time = Date.parse("2026-12-15T10:00:00Z");
    store.record(visit({}));

    const [vortoj, poker] = store.statistics(apps, 0).apps;

    expect(vortoj!.since).toBe("2026-12-14");
    expect(vortoj!.days).toHaveLength(statisticsDays);
    expect(vortoj!.days.slice(-2)).toEqual([
      { day: "2026-12-14", visitors: 2, views: 3, signedIn: 0 },
      { day: "2026-12-15", visitors: 1, views: 1, signedIn: 0 },
    ]);
    expect(vortoj!.paths).toEqual([
      { key: "/vortoj/", views: 3 },
      { key: "/vortoj/room/:id", views: 1 },
    ]);
    expect(vortoj!.referrers).toEqual([{ key: "search.example", views: 1 }]);
    expect(vortoj!.devices).toEqual({ mobile: 1, desktop: 2 });
    expect(poker!.days.at(-2)).toEqual({ day: "2026-12-14", visitors: 1, views: 1, signedIn: 0 });
  });

  it("forgets the previous day's salt and visitor hashes when a new day starts", () => {
    const db = database();
    let time = Date.parse("2026-12-14T10:00:00Z");
    let salts = 0;

    const store = createStatisticsStore(db, {
      now: () => time,
      randomSalt: () => `salt-${++salts}`,
    });

    store.record(visit({}));
    store.record(visit({}));
    expect(salts).toBe(1);
    time = Date.parse("2026-12-15T10:00:00Z");
    store.record(visit({}));

    expect(salts).toBe(2);
    expect(
      db
        .select()
        .from(visitors)
        .all()
        .map((row) => row.day),
    ).toEqual(["2026-12-15"]);
    expect(store.statistics(apps, 0).apps[0]!.days.at(-2)!.visitors).toBe(1);
  });

  it("returns empty days for apps without visits", () => {
    const store = createStatisticsStore(database(), {
      now: () => Date.parse("2026-12-14T10:00:00Z"),
    });

    const [vortoj] = store.statistics(apps, 0).apps;

    expect(vortoj!.days.every((day) => day.visitors === 0 && day.views === 0)).toBe(true);
    expect(vortoj!.days.at(-1)!.day).toBe("2026-12-14");
    expect(vortoj!.since).toBeNull();
    expect(vortoj!.paths).toEqual([]);
  });
});

describe("account use", () => {
  it("counts an account once per app and day and groups accounts by the apps they use", () => {
    let time = Date.parse("2026-11-01T10:00:00Z");
    const store = createStatisticsStore(database(), { now: () => time });

    store.recordUse("vortoj", "ben");
    time = Date.parse("2026-12-14T10:00:00Z");
    store.recordUse("vortoj", "ann");
    store.recordUse("vortoj", "ann");
    store.recordUse("poker", "ann");
    store.recordUse("vortoj", "cem");
    time = Date.parse("2026-12-15T10:00:00Z");
    store.recordUse("vortoj", "ann");

    const statistics = store.statistics(
      [
        { id: "vortoj", title: "Vortoj", accountIds: () => ["ann", "dora"] },
        { id: "poker", title: "Scrum poker", accountIds: () => null },
      ],
      9,
    );

    expect(statistics.apps[0]!.days.slice(-2).map((day) => day.signedIn)).toEqual([2, 1]);
    // Dora only has data, Ben and Cem only looked; Ben did so before the period.
    expect(statistics.apps[0]!.accounts).toEqual({ total: 4, active: 2 });
    expect(statistics.apps[1]!.accounts).toBeNull();
    expect(statistics.accounts).toEqual({ total: 9, active: 2 });
    expect(statistics.combinations).toEqual([
      { apps: ["poker", "vortoj"], accounts: 1 },
      { apps: ["vortoj"], accounts: 1 },
    ]);
    expect(JSON.stringify(statistics)).not.toMatch(/ann|ben|cem|dora/);
  });

  it("forgets an account that objects, leaves it out of every total and can count it again", () => {
    const db = database();
    const store = createStatisticsStore(db, { now: () => Date.parse("2026-12-14T10:00:00Z") });
    const tracked = [{ id: "vortoj", title: "Vortoj", accountIds: () => ["ann", "ben"] }];

    store.recordUse("vortoj", "ann");
    store.recordUse("vortoj", "ben");
    store.setObjection("ann", true);
    store.setObjection("ann", true);
    store.recordUse("vortoj", "ann");

    const without = store.statistics(tracked, 2);

    expect(db.select().from(usage).all()).toEqual([
      { app: "vortoj", userId: "ben", lastDay: "2026-12-14" },
    ]);
    expect(without.accounts).toEqual({ total: 1, active: 1 });
    expect(without.apps[0]!.accounts).toEqual({ total: 1, active: 1 });
    expect(without.combinations).toEqual([{ apps: ["vortoj"], accounts: 1 }]);

    store.setObjection("ann", false);
    store.recordUse("vortoj", "ann");

    expect(db.select().from(objections).all()).toEqual([]);
    expect(store.statistics(tracked, 2).accounts).toEqual({ total: 2, active: 2 });
  });

  it("retries after pending migrations or a failure and never throws", () => {
    const db = database();
    let time = Date.parse("2026-12-14T10:00:00Z");
    let ready: () => boolean = () => false;
    const messages: string[] = [];

    const record = createUseRecorder({
      db,
      ready: () => ready(),
      now: () => time,
      log: (message) => messages.push(message),
    });

    record("vortoj", "ann");

    ready = () => {
      throw new Error("storage unavailable");
    };

    expect(() => record("vortoj", "ann")).not.toThrow();
    expect(messages).toEqual(["App use not recorded"]);
    expect(db.select().from(usage).all()).toEqual([]);

    ready = () => true;
    record("vortoj", "ann");
    time = Date.parse("2026-12-15T10:00:00Z");
    record("vortoj", "ann");
    expect(db.select().from(usage).all()).toEqual([
      { app: "vortoj", userId: "ann", lastDay: "2026-12-15" },
    ]);
  });
});

describe("visit recorder", () => {
  const page: PageLoad = {
    app: "vortoj",
    path: "/vortoj/",
    header: (name) => (name === "User-Agent" ? "Mozilla/5.0 Firefox/140.0" : undefined),
  };

  it("records page loads once storage is ready and never throws", () => {
    const db = database();
    let ready = false;
    const messages: string[] = [];

    const record = createVisitRecorder({
      db,
      origin: "https://apps.example.test",
      ready: () => ready,
      log: (message) => messages.push(message),
    });

    record(page);
    expect(db.select().from(visitors).all()).toEqual([]);
    ready = true;
    record(page);
    expect(db.select().from(visitors).all()).toHaveLength(1);

    const failing = createVisitRecorder({
      db,
      origin: "https://apps.example.test",
      ready: () => {
        throw new Error("storage unavailable");
      },
      log: (message) => messages.push(message),
    });

    expect(() => failing(page)).not.toThrow();
    expect(messages).toEqual(["Visit not recorded"]);
  });
});
