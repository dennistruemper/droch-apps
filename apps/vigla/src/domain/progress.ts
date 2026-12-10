import { cadenceWeeks } from "./events.ts";
import { compareHlc } from "./hlc.ts";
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

/** A due week up to this week: counted, missed, or still open. */
export type DueWeek =
  | { week: string; state: "done"; testDayId: string }
  | { week: string; state: "missed" }
  | { week: string; state: "open" };

export type ScheduleStatus =
  /** This week is a due week without a counted test day. */
  | { kind: "due"; week: string }
  /** The most recent due week passed without a counted test day; a test day still counts for it. */
  | { kind: "overdue"; since: string }
  /** No test day can count before `week`, `weeksUntil` (≥ 1) weeks from this week. */
  | { kind: "next"; week: string; weeksUntil: number };

export type Schedule = {
  /** The cadence that applies this week. */
  everyWeeks: number;
  /** Monday of the week from which the current cadence applies; null before any test day or change. */
  since: string | null;
  lastTestDate: string | null;
  status: ScheduleStatus;
  /** Every due week up to the most recent one, oldest first, across all cadence changes. */
  weeks: DueWeek[];
  /** Completed test days that count for a due week, by test day ID: the due week's Monday. */
  counted: ReadonlyMap<string, string>;
};

/**
 * A stretch of weeks with one cadence, from `from` up to the next segment's `from`.
 * Its due weeks are the weeks on the grid `phase ± k·everyWeeks` within that stretch.
 */
type Segment = { from: string; phase: string; everyWeeks: number };

/** The first week on or after `week` on a segment's grid. */
function gridWeekFrom(segment: Segment, week: string) {
  const steps = Math.ceil(weeksBetween(segment.phase, week) / segment.everyWeeks);

  return addDays(segment.phase, steps * segment.everyWeeks * 7);
}

/**
 * Cadence segments in week order. Before any change, the default cadence runs from
 * the week of the first completed test day. Each change (in HLC order) starts a new
 * grid from its own week; it replaces segments starting in or after that week and
 * leaves earlier weeks on the grid they had.
 */
function cadenceSegments(projection: Projection, firstTestWeek: string | null) {
  const segments: Segment[] = firstTestWeek
    ? [{ from: firstTestWeek, phase: firstTestWeek, everyWeeks: cadenceWeeks.default }]
    : [];

  for (const change of projection.cadenceChanges) {
    const from = weekStart(change.date);

    while (segments.length && segments.at(-1)!.from >= from) segments.pop();
    segments.push({ from, phase: change.anchorWeek, everyWeeks: change.everyWeeks });
  }

  return segments;
}

/** Due weeks on or before `until` (a Monday), oldest first. */
function dueWeeksUntil(segments: readonly Segment[], until: string) {
  const weeks: string[] = [];

  segments.forEach((segment, index) => {
    const end = segments[index + 1]?.from;

    for (
      let week = gridWeekFrom(segment, segment.from);
      week <= until && (!end || week < end);
      week = addDays(week, segment.everyWeeks * 7)
    )
      weeks.push(week);
  });

  return weeks;
}

/** The first due week after `week`, or null without any segment. */
function nextDueWeek(segments: readonly Segment[], week: string) {
  const after = addDays(week, 7);

  for (const [index, segment] of segments.entries()) {
    const end = segments[index + 1]?.from;
    const candidate = gridWeekFrom(segment, segment.from > after ? segment.from : after);

    if (!end || candidate < end) return candidate;
  }

  return null;
}

/**
 * Test weeks are every N-th ISO week, 4 by default from the week of the first
 * completed test day. A cadence change applies from the week it was made: weeks
 * before it keep the grid they had, so past due weeks never move. A completed test
 * day can only count for the most recent due week on or before its own week, and
 * exactly one test day counts per due week: the first by HLC. A late test day
 * therefore catches up only on the most recent missed due week; earlier ones stay
 * missed. Test days before the first due week, or in a due period that already has
 * one, count for nothing.
 */
export function schedule(projection: Projection, today: string): Schedule {
  const completed = [...projection.testDays.values()]
    .filter((day) => day.completed)
    .sort((a, b) => compareHlc(a.startedAt, b.startedAt));

  const dates = completed.map((day) => day.date).sort();
  const lastTestDate = dates.at(-1) ?? null;
  const thisWeek = weekStart(today);
  const segments = cadenceSegments(projection, dates[0] ? weekStart(dates[0]) : null);
  const current = segments.findLast((segment) => segment.from <= thisWeek) ?? segments[0];
  const everyWeeks = current?.everyWeeks ?? cadenceWeeks.default;
  const since = current?.from ?? null;
  const counted = new Map<string, string>();

  if (!segments.length)
    return {
      everyWeeks,
      since,
      lastTestDate,
      status: { kind: "due", week: thisWeek },
      weeks: [],
      counted,
    };

  const lastTestWeek = lastTestDate ? weekStart(lastTestDate) : thisWeek;
  const due = dueWeeksUntil(segments, lastTestWeek > thisWeek ? lastTestWeek : thisWeek);
  const byWeek = new Map<string, string>();

  for (const day of completed) {
    const week = weekStart(day.date);
    const dueWeek = due.findLast((entry) => entry <= week);

    if (!dueWeek || byWeek.has(dueWeek)) continue;
    byWeek.set(dueWeek, day.id);
    counted.set(day.id, dueWeek);
  }

  const past = due.filter((week) => week <= thisWeek);

  const weeks = past.map((week, index): DueWeek => {
    const testDayId = byWeek.get(week);

    if (testDayId) return { week, state: "done", testDayId };

    return index < past.length - 1 ? { week, state: "missed" } : { week, state: "open" };
  });

  const latest = past.at(-1);
  let status: ScheduleStatus;

  if (latest && !byWeek.has(latest))
    status =
      latest === thisWeek ? { kind: "due", week: latest } : { kind: "overdue", since: latest };
  else {
    const week = nextDueWeek(segments, thisWeek)!;
    status = { kind: "next", week, weeksUntil: weeksBetween(thisWeek, week) };
  }

  return { everyWeeks, since, lastTestDate, status, weeks, counted };
}

/**
 * The due week a cadence change made today anchors its new grid at. After a counted
 * due week, the next one follows the new cadence from it (or is this week if that is
 * already past); a counted test day this week stays on the new grid. Otherwise, with
 * a due, overdue or no test week yet, the new grid starts with this week.
 */
export function cadenceAnchor(current: Schedule, everyWeeks: number, today: string) {
  const thisWeek = weekStart(today);
  const last = current.weeks.at(-1);

  if (last?.state !== "done") return thisWeek;
  const next = addDays(last.week, everyWeeks * 7);

  return next > thisWeek ? next : thisWeek;
}

/**
 * Whether a new test day may start today: only in a due week without a counted test
 * day (or after it, while it is the most recent due week), and only when no test day
 * is already open. Early test days are never possible.
 */
export function testDayStart(
  projection: Projection,
  today: string,
):
  | { ok: true }
  | { ok: false; reason: "open" }
  | { ok: false; reason: "not-due"; nextWeek: string } {
  if (openTestDay(projection)) return { ok: false, reason: "open" };
  const { status } = schedule(projection, today);

  return status.kind === "next"
    ? { ok: false, reason: "not-due", nextWeek: status.week }
    : { ok: true };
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
