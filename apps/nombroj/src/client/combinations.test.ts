import { describe, expect, it } from "vitest";
import { appColors, appsPerAccount, circle, circleOrder } from "./combinations.ts";

const combinations = [
  { apps: ["kunludo"], accounts: 6 },
  { apps: ["kunludo", "vortoj"], accounts: 2 },
  { apps: ["kunludo", "vigla", "vortoj"], accounts: 1 },
  { apps: ["enigmo"], accounts: 1 },
];

describe("apps used together", () => {
  it("shares accounts by how many apps they use", () => {
    expect(appsPerAccount(combinations)).toEqual([0.7, 0.2, 0.1]);
    expect(appsPerAccount([])).toEqual([]);
  });

  it("counts an account of three apps in each of its three pairs", () => {
    const { segments, ribbons } = circle(combinations);

    expect(
      Object.fromEntries(ribbons.map(({ apps, shared }) => [apps.toSorted().join("+"), shared])),
    ).toEqual({ "kunludo+vortoj": 3, "kunludo+vigla": 1, "vigla+vortoj": 1 });
    expect(Object.fromEntries(segments.map(({ app, accounts }) => [app, accounts]))).toEqual({
      kunludo: 9,
      vortoj: 3,
      vigla: 1,
      enigmo: 1,
    });
    expect(ribbons.find(({ shared }) => shared === 3)!.smaller).toBe("vortoj");

    for (const { path } of [...segments, ...ribbons]) expect(path).not.toMatch(/NaN|undefined/);
  });

  it("draws apps that share no accounts without ribbons", () => {
    const { segments, ribbons } = circle([{ apps: ["vigla"], accounts: 2 }]);

    expect(ribbons).toEqual([]);
    expect(segments).toHaveLength(1);
    expect(segments[0]!.path).not.toContain("NaN");
    expect(circle([])).toEqual({ segments: [], ribbons: [] });
  });

  it.each([5, 10])("keeps the heaviest pairs next to each other among %i apps", (size) => {
    // Apps whose numbers differ by two share accounts, so their order must change.
    const apps = Array.from({ length: size }, (_, index) => String(index));

    const shared = (a: string, b: string) =>
      (Math.abs(Number(a) - Number(b)) === 2 ? 10 : 0) + (a !== b ? 1 : 0);

    const order = circleOrder(apps, shared);
    const heavy = order.filter((app, index) => shared(order.at(index - 1)!, app) > 10);

    expect(order.toSorted()).toEqual(apps.toSorted());
    expect(heavy.length).toBeGreaterThanOrEqual(size - 2);
  });

  it("keeps an app's color when other apps are added and runs out gracefully", () => {
    expect(appColors(["vortoj", "vigla"]).get("vigla")).toBe(
      appColors(["enigmo", "kunludo", "vigla"]).get("vigla")!,
    );
    const many = [...appColors(["a", "b", "c", "d", "e"]).values()];

    expect(new Set(many.slice(0, 4)).size).toBe(4);
    expect(many[4]).toBeNull();
  });
});
