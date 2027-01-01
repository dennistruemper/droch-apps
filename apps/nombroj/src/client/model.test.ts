import { describe, expect, it } from "vitest";
import type { AppStatistics, Statistics } from "../contracts/index.ts";
import { allApps, init, signedInShare, update, visitorsPerDay } from "./model.ts";

const app = (
  id: string,
  visitors: number[],
  paths: AppStatistics["paths"] = [],
): AppStatistics => ({
  id,
  title: id,
  since: "2026-12-10",
  days: visitors.map((count, index) => ({
    day: `2026-12-${String(10 + index).padStart(2, "0")}`,
    visitors: count,
    views: count * 2,
    signedIn: Math.floor(count / 2),
  })),
  accounts: { total: 4, active: 2 },
  paths,
  referrers: [],
  devices: { mobile: 1, desktop: visitors.length },
});

const statistics: Statistics = {
  apps: [
    app("vortoj", [1, 2, 3], [{ key: "/vortoj/", views: 4 }]),
    app("poker", [0, 0, 5], [{ key: "/poker/", views: 9 }]),
  ],
  accounts: { total: 5, active: 3 },
  combinations: [{ apps: ["poker", "vortoj"], accounts: 1 }],
};

describe("dashboard model", () => {
  it("ignores answers to replaced requests", () => {
    const loading = init().model;
    const loaded = update(loading, { kind: "loaded", id: 1, statistics }).model;
    const reloading = update(loaded, { kind: "reload" });

    expect(reloading.commands).toEqual([{ kind: "fetch", id: 2 }]);
    expect(update(reloading.model, { kind: "loaded", id: 1, statistics }).model).toBe(
      reloading.model,
    );
    expect(update(reloading.model, { kind: "reload" }).commands).toEqual([]);
  });

  it("separates a missing permission from a failure that can be retried", () => {
    const loading = init().model;

    expect(
      update(loading, { kind: "failed", id: 1, status: 403, message: "No access" }).model.request,
    ).toEqual({ kind: "forbidden", message: "No access" });
    expect(
      update(loading, { kind: "failed", id: 1, status: 0, message: "Offline" }).model.request,
    ).toEqual({ kind: "failed", message: "Offline" });
  });

  it("adds the apps together for the overall view", () => {
    const all = allApps(statistics);

    expect(all.days.map((day) => day.visitors)).toEqual([1, 2, 8]);
    expect(all.paths.map((row) => row.key)).toEqual(["/poker/", "/vortoj/"]);
    expect(all.devices).toEqual({ mobile: 2, desktop: 6 });
    // An account using both apps counts once, so this is not the sum of the apps.
    expect(all.accounts).toEqual({ total: 5, active: 3 });
  });

  it("averages visitors over the counted days only", () => {
    const vortoj = app("vortoj", [0, 2, 4]);

    expect(visitorsPerDay(vortoj, 30)).toBe(2);
    expect(visitorsPerDay(vortoj, 2)).toBe(3);
    // Counting started on the second day, so the first one is not an empty day.
    expect(visitorsPerDay({ ...vortoj, since: "2026-12-11" }, 30)).toBe(3);
    expect(visitorsPerDay({ ...vortoj, since: null }, 30)).toBe(0);
  });

  it("leaves apps without sign-in out of the signed-in share", () => {
    const vortoj = app("vortoj", [4, 4]);
    const poker = { ...app("poker", [50, 50]), accounts: null };

    expect(signedInShare([vortoj, poker])).toBe(0.5);
    expect(signedInShare([poker])).toBeNull();
    expect(signedInShare([app("vigla", [0, 0])])).toBeNull();
  });

  it("opens one row at a time and closes it again", () => {
    const loading = init().model;
    const opened = update(loading, { kind: "toggle", app: "vortoj" }).model;

    expect(opened.open).toBe("vortoj");
    expect(update(opened, { kind: "toggle", app: "all" }).model.open).toBe("all");
    expect(update(opened, { kind: "toggle", app: "vortoj" }).model.open).toBeNull();
  });
});
