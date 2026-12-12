import { describe, expect, it } from "vitest";
import { chartGeometry } from "./chart.ts";

describe("goal chart", () => {
  it("runs the time axis to the target date and breaks the line at a protocol revision", () => {
    const chart = chartGeometry({
      today: "2026-12-06",
      revisions: [{ date: "2026-10-01", label: "rev 2" }],
      series: [
        {
          alt: false,
          points: [
            { date: "2026-09-13", value: 6, revision: 1 },
            { date: "2026-10-11", value: 7, revision: 2 },
            { date: "2026-11-08", value: 7, revision: 2 },
          ],
          skips: [],
          target: { value: 12, from: "2026-09-13", until: "2027-06-01", label: "target 12" },
        },
      ],
    });

    const [series] = chart.series;
    expect(series?.lines).toHaveLength(1);
    expect(series?.points).toHaveLength(3);
    expect(series!.target!.x2).toBeGreaterThan(chart.today);
    expect(chart.today).toBeGreaterThan(series!.points[2]!.x);
    expect(chart.revisions).toHaveLength(1);
    expect(chart.revisions[0]!.x).toBeGreaterThan(series!.points[0]!.x);
    expect(chart.revisions[0]!.x).toBeLessThan(series!.points[1]!.x);
    expect(series!.target!.y).toBeLessThan(series!.points[2]!.y);
    // The first label is the month of the first point, starting at the axis.
    expect(chart.months[0]).toEqual({ x: chart.left, label: "Sep" });
    expect(chart.months[0]!.x).toBeLessThanOrEqual(series!.points[0]!.x);
    expect(chart.months.map((month) => month.label)).toEqual(["Sep", "Nov", "Jan", "Mar", "May"]);
  });

  it("draws an empty goal without results", () => {
    const chart = chartGeometry({
      today: "2026-12-06",
      revisions: [],
      series: [{ alt: false, points: [], skips: [], target: null }],
    });

    expect(chart.series[0]?.lines).toEqual([]);
    expect(chart.grid.length).toBeGreaterThan(0);
  });
});
