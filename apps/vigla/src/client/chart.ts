import { addDays, daysBetween } from "../domain/index.ts";
import { formatValue, monthShort } from "./format.ts";

export type ChartSeries = {
  /** Results in date order; a change of protocol revision breaks the line. */
  points: { date: string; value: number; revision: number }[];
  skips: { date: string }[];
  target: { value: number; from: string; until: string; label: string } | null;
  /** Earlier or other variants of the same metric family, drawn dashed. */
  alt: boolean;
};

export type ChartGeometry = ReturnType<typeof chartGeometry>;

/** Pure layout for the goal chart: a time axis running to the target date. */
export function chartGeometry(
  input: { series: ChartSeries[]; revisions: { date: string; label: string }[]; today: string },
  width = 340,
  height = 200,
) {
  const dates = [
    input.today,
    ...input.series.flatMap((series) => [
      ...series.points.map((point) => point.date),
      ...series.skips.map((skip) => skip.date),
      ...(series.target ? [series.target.from, series.target.until] : []),
    ]),
  ].sort();

  // The axis starts on the first day of the earliest month, so its label covers the first point.
  const start = `${addDays(dates[0]!, -6).slice(0, 7)}-01`;

  const end = addDays(
    dates.at(-1)! > addDays(input.today, 14) ? dates.at(-1)! : addDays(input.today, 14),
    4,
  );

  const span = Math.max(1, daysBetween(start, end));

  const values = input.series.flatMap((series) => [
    ...series.points.map((point) => point.value),
    ...(series.target ? [series.target.value] : []),
  ]);

  const top = Math.max(1, ...values) * 1.15;
  const [left, right, upper, lower] = [28, 10, 16, 26];
  const x = (date: string) => left + (daysBetween(start, date) / span) * (width - left - right);
  const y = (value: number) => upper + (1 - value / top) * (height - upper - lower);
  const step = top > 100 ? 50 : top > 40 ? 10 : top > 15 ? 5 : 2;

  const grid = Array.from({ length: Math.floor(top / step) + 1 }, (_, index) => index * step).map(
    (value) => ({ y: y(value), label: String(value) }),
  );

  // Each label starts at the first day of its month; one too close to the edge is left out.
  const months: { x: number; label: string }[] = [];

  for (let month = start, guard = 0; month <= end && guard < 60; guard++) {
    if (x(month) <= width - right - 18) months.push({ x: x(month), label: monthShort(month) });
    month = addDays(month, 32).slice(0, 7) + "-01";
  }

  const every = months.length > 6 ? 2 : 1;

  return {
    width,
    height,
    left,
    right,
    upper,
    axis: y(0),
    grid,
    months: months.filter((_, index) => index % every === 0),
    today: x(input.today),
    revisions: input.revisions
      .filter((revision) => revision.date > start && revision.date < end)
      .map((revision) => ({ x: x(revision.date), label: revision.label })),
    series: input.series.map((series) => {
      const segments: string[] = [];
      let current: string[] = [];
      let revision: number | null = null;

      for (const point of series.points) {
        if (revision !== null && point.revision !== revision) {
          segments.push(current.join(" "));
          current = [];
        }

        revision = point.revision;
        current.push(`${x(point.date).toFixed(1)},${y(point.value).toFixed(1)}`);
      }

      segments.push(current.join(" "));

      return {
        alt: series.alt,
        lines: segments.filter((segment) => segment.includes(" ")),
        points: series.points.map((point) => ({
          x: x(point.date),
          y: y(point.value),
          label: formatValue(point.value),
        })),
        skips: series.skips.map((skip) => ({ x: x(skip.date) })),
        target: series.target
          ? {
              x1: x(series.target.from),
              x2: x(series.target.until),
              y: y(series.target.value),
              label: series.target.label,
            }
          : null,
      };
    }),
  };
}
