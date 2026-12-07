import { cadenceWeeks } from "./events.ts";
import type { Goal, Projection, Result, TestDay, Track } from "./projection.ts";

const dayMs = 86400000;

/** Calendar arithmetic on local "YYYY-MM-DD" dates, independent of time zones. */
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);
}

/** The Monday of the ISO week (Monday–Sunday) that contains a date. */
export function weekStart(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();

  return addDays(date, -((weekday + 6) % 7));
}

export function weeksBetween(fromWeek: string, toWeek: string) {
  return Math.round(daysBetween(fromWeek, toWeek) / 7);
}

export function trackName(projection: Projection, trackId: string) {
  const track = projection.tracks.get(trackId);
  const metric = track ? projection.metrics.get(track.metricId) : undefined;
  const base = metric?.name ?? trackId;
  const short = metric?.shortName ?? base;

  if (!track || track.variant === "standard") return { name: base, short };

  return { name: `${base}, ${track.variant}`, short: `${short}, ${track.variant}` };
}

/** Active goals in the fixed test order. */
export function activeGoals(projection: Projection): { goal: Goal; track: Track }[] {
  const active = [...projection.goals.values()].filter((goal) => goal.status.kind === "active");

  return projection.trackOrder.flatMap((trackId) => {
    const goal = active.find((entry) => entry.trackId === trackId);
    const track = projection.tracks.get(trackId);

    return goal && track && !track.archived ? [{ goal, track }] : [];
  });
}

/** Test days that hold at least one result or skip, oldest first. */
export function testDayHistory(projection: Projection): TestDay[] {
  return [...projection.testDays.values()]
    .filter((day) => day.entries.size > 0)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
}

export function openTestDay(projection: Projection): TestDay | null {
  const open = [...projection.testDays.values()]
    .filter((day) => !day.completed)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  return open.at(-1) ?? null;
}

export type Schedule = {
  everyWeeks: number;
  /** Monday of the first due week; null until a test day or an explicit cadence exists. */
  anchorWeek: string | null;
  lastTestDate: string | null;
  /** Monday of the earliest due week no test day satisfies; overdue when in the past. */
  dueWeek: string;
  /** Whole weeks from this week to `dueWeek`; 0 this week, negative when overdue. */
  weeksUntil: number;
};

/**
 * Test weeks are every N-th ISO week from the anchor week (by default the week of the
 * first completed test day). The grid never moves. Completed test days in date order
 * satisfy due weeks: a day in or after unsatisfied due weeks satisfies all of them (in
 * the week, or late), and a day before the next due week satisfies that one (early).
 */
export function schedule(projection: Projection, today: string): Schedule {
  const dates = [...projection.testDays.values()]
    .filter((day) => day.completed)
    .map((day) => day.date)
    .sort();

  const everyWeeks = projection.cadence?.everyWeeks ?? cadenceWeeks.default;
  const anchorWeek = projection.cadence?.anchorWeek ?? (dates[0] ? weekStart(dates[0]) : null);
  const lastTestDate = dates.at(-1) ?? null;
  const thisWeek = weekStart(today);

  if (!anchorWeek)
    return { everyWeeks, anchorWeek, lastTestDate, dueWeek: thisWeek, weeksUntil: 0 };

  // Due weeks 0 … satisfied-1 are satisfied; satisfaction always grows as a prefix.
  let satisfied = 0;

  for (const date of dates) {
    const week = weeksBetween(anchorWeek, weekStart(date));
    const latestDue = week >= 0 ? Math.floor(week / everyWeeks) : -1;

    if (latestDue >= satisfied) satisfied = latestDue + 1;
    else if (week < 0 || week % everyWeeks !== 0) satisfied++;
  }

  const dueWeek = addDays(anchorWeek, satisfied * everyWeeks * 7);

  return {
    everyWeeks,
    anchorWeek,
    lastTestDate,
    dueWeek,
    weeksUntil: weeksBetween(thisWeek, dueWeek),
  };
}

export type Cell =
  | { kind: "result"; result: Result }
  | { kind: "skipped"; reason: string }
  | { kind: "none" };

export type Change =
  | { kind: "delta"; value: number; since: string }
  | { kind: "previous-skipped"; reason: string; date: string; sinceBaseline: number | null }
  | { kind: "latest-skipped"; reason: string }
  | { kind: "first" }
  | { kind: "none" };

export type GoalSummary = {
  goal: Goal;
  track: Track;
  name: string;
  short: string;
  /** Every test day with an entry for this track, oldest first. */
  entries: { day: TestDay; cell: Cell }[];
  baseline: Result | null;
  latest: Result | null;
  previous: { day: TestDay; cell: Cell } | null;
  change: Change;
};

function cellFor(projection: Projection, day: TestDay, trackId: string): Cell {
  const entry = day.entries.get(trackId);

  if (!entry) return { kind: "none" };

  if (entry.kind === "skipped") return { kind: "skipped", reason: entry.reason };
  const result = projection.results.get(entry.resultId);

  return result && !result.voided ? { kind: "result", result } : { kind: "none" };
}

export function goalSummary(projection: Projection, goal: Goal): GoalSummary | null {
  const track = projection.tracks.get(goal.trackId);

  if (!track) return null;

  const entries = testDayHistory(projection)
    .map((day) => ({ day, cell: cellFor(projection, day, track.id) }))
    .filter((entry) => entry.cell.kind !== "none");

  const resultsSinceGoal = entries.flatMap((entry) =>
    entry.cell.kind === "result" && entry.day.date >= goal.setOn ? [entry.cell.result] : [],
  );

  const chosen = goal.baselineResultId ? projection.results.get(goal.baselineResultId) : undefined;
  const baseline = chosen && !chosen.voided ? chosen : (resultsSinceGoal[0] ?? null);
  const last = entries.at(-1) ?? null;
  const previous = entries.at(-2) ?? null;

  const results = entries.flatMap((entry) =>
    entry.cell.kind === "result" ? [entry.cell.result] : [],
  );

  const latest = results.at(-1) ?? null;
  let change: Change = { kind: "none" };

  if (last?.cell.kind === "skipped") change = { kind: "latest-skipped", reason: last.cell.reason };
  else if (last?.cell.kind === "result" && !previous) change = { kind: "first" };
  else if (last?.cell.kind === "result" && previous?.cell.kind === "result")
    change = {
      kind: "delta",
      value: round(last.cell.result.value - previous.cell.result.value),
      since: previous.day.date,
    };
  else if (last?.cell.kind === "result" && previous?.cell.kind === "skipped")
    change = {
      kind: "previous-skipped",
      reason: previous.cell.reason,
      date: previous.day.date,
      sinceBaseline:
        baseline && baseline.id !== last.cell.result.id
          ? round(last.cell.result.value - baseline.value)
          : null,
    };

  const { name, short } = trackName(projection, track.id);

  return { goal, track, name, short, entries, baseline, latest, previous, change };
}

/** The home table: active goals in test order with the most recent test days as columns. */
export function goalTable(projection: Projection, columns = 3) {
  const days = testDayHistory(projection).slice(-columns);

  return {
    days,
    rows: activeGoals(projection).flatMap(({ goal, track }) => {
      const summary = goalSummary(projection, goal);

      return summary
        ? [{ ...summary, cells: days.map((day) => cellFor(projection, day, track.id)) }]
        : [];
    }),
  };
}

export type DistributionRow = {
  trackId: string;
  weighted: number;
  exercises: { id: string; name: string; weight: "primary" | "secondary" }[];
};

/**
 * Sets per goal over the last N days: a primary contribution counts 1 and a
 * secondary one 0.5. Information only; no thresholds or warnings.
 */
export function trainingDistribution(projection: Projection, today: string, days = 28) {
  const from = addDays(today, -(days - 1));
  const counts = new Map<string, number>();

  for (const set of projection.sets.values()) {
    if (set.voided || set.date < from || set.date > today) continue;
    const exercise = projection.exercises.get(set.exerciseId);

    for (const [trackId, weight] of exercise?.contributions ?? [])
      counts.set(trackId, (counts.get(trackId) ?? 0) + (weight === "primary" ? 1 : 0.5));
  }

  const rows: DistributionRow[] = activeGoals(projection).map(({ track }) => ({
    trackId: track.id,
    weighted: counts.get(track.id) ?? 0,
    exercises: [...projection.exercises.values()].flatMap((exercise) => {
      const weight = exercise.contributions.get(track.id);

      return weight && !exercise.archived ? [{ id: exercise.id, name: exercise.name, weight }] : [];
    }),
  }));

  return { from, to: today, rows };
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}
