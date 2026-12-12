import { cadenceWeeks } from "./events.ts";
import { compareHlc } from "./hlc.ts";
import { presetShortName } from "./presets.ts";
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
  const short = (metric && presetShortName(metric.id)) ?? metric?.shortName ?? base;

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

/** Test days that hold at least one result or skip, oldest first; discarded ones are gone. */
export function testDayHistory(projection: Projection): TestDay[] {
  return [...projection.testDays.values()]
    .filter((day) => day.entries.size > 0 && !day.discarded)
    .sort((a, b) => compareHlc(a.startedAt, b.startedAt));
}

export function openTestDay(projection: Projection): TestDay | null {
  const open = [...projection.testDays.values()]
    .filter((day) => !day.completed && !day.discarded)
    .sort((a, b) => compareHlc(a.startedAt, b.startedAt));

  return open.at(-1) ?? null;
}

/** Completed test days that count for a due week, oldest first. */
export function countedTestDays(projection: Projection): TestDay[] {
  const completed = [...projection.testDays.values()].filter(
    (day) => day.completed && !day.discarded,
  );

  const last = completed
    .map((day) => day.date)
    .sort()
    .at(-1);

  if (!last) return [];
  // Counting never depends on today: every completed day lies on or before `last`.
  const { counted } = schedule(projection, last);

  return completed
    .filter((day) => counted.has(day.id))
    .sort((a, b) => compareHlc(a.startedAt, b.startedAt));
}

/** How a test day relates to the week grid, for labels in histories. */
export function testDayStanding(
  day: TestDay,
  counted: ReadonlyMap<string, string>,
): "counted" | "extra" | "in-progress" {
  if (!day.completed) return "in-progress";

  return counted.has(day.id) ? "counted" : "extra";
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
    .filter((day) => day.completed && !day.discarded)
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

/**
 * The change of a result since the last recorded result of the same goal on an
 * earlier counted test day. `adjacent` is false when that result is older than the
 * immediately previous counted test day (skipped or not planned there), so the UI
 * names its date. Skips never count as a result.
 */
export type Change =
  | { kind: "delta"; value: number; since: string; adjacent: boolean }
  | { kind: "latest-skipped"; reason: string }
  | { kind: "first" }
  | { kind: "none" };

export type GoalSummary = {
  /** The active goal, or for a goal page without one the latest retired goal. */
  goal: Goal | null;
  track: Track;
  name: string;
  short: string;
  /** Every counted test day with an entry for this track, oldest first. */
  entries: { day: TestDay; cell: Cell }[];
  baseline: Result | null;
  /** Why the chosen baseline no longer applies; null when it does or none was chosen. */
  baselineChange: BaselineChange | null;
  latest: Result | null;
  /** The result `change` compares the latest one with. */
  previous: { day: TestDay; result: Result } | null;
  change: Change;
};

/**
 * Why a goal's chosen baseline result stopped qualifying: it was voided, its test day
 * was discarded, is not completed or does not count for a due week, a later result or
 * a skip replaced it on that day, or the result is unknown or belongs to another goal.
 */
export type BaselineChange = {
  resultId: string;
  reason: "voided" | "discarded" | "unfinished" | "extra" | "replaced" | "unknown";
};

/**
 * Results that can be a track's baseline: the recorded result of each counted test day,
 * oldest first. Voided, replaced and skipped entries and results of unfinished,
 * discarded or extra test days count for nothing, so they never qualify.
 */
export function baselineCandidates(
  projection: Projection,
  trackId: string,
  counted: readonly TestDay[] = countedTestDays(projection),
): { day: TestDay; result: Result }[] {
  return counted.flatMap((day) => {
    const cell = cellFor(projection, day, trackId);

    return cell.kind === "result" ? [{ day, result: cell.result }] : [];
  });
}

/**
 * A goal's baseline: the chosen result while it qualifies, otherwise the first
 * qualifying result on or after the day the goal was set, or none. A chosen result
 * that no longer qualifies is reported with the reason, so the UI can say so.
 */
function resolveBaseline(
  projection: Projection,
  goal: Goal,
  candidates: readonly { day: TestDay; result: Result }[],
  counted: readonly TestDay[],
): { baseline: Result | null; baselineChange: BaselineChange | null } {
  const chosenId = goal.baselineResultId;
  const chosen = chosenId ? candidates.find((entry) => entry.result.id === chosenId) : undefined;

  if (chosen) return { baseline: chosen.result, baselineChange: null };
  const fallback = candidates.find((entry) => entry.day.date >= goal.setOn)?.result ?? null;

  return {
    baseline: fallback,
    baselineChange: chosenId
      ? { resultId: chosenId, reason: baselineRejection(projection, goal, chosenId, counted) }
      : null,
  };
}

function baselineRejection(
  projection: Projection,
  goal: Goal,
  resultId: string,
  counted: readonly TestDay[],
): BaselineChange["reason"] {
  const result = projection.results.get(resultId);
  const day = result && projection.testDays.get(result.testDayId);

  if (!result || !day || result.trackId !== goal.trackId) return "unknown";

  if (result.voided) return "voided";

  if (day.discarded) return "discarded";

  if (!day.completed) return "unfinished";

  return counted.some((entry) => entry.id === day.id) ? "replaced" : "extra";
}

export function cellFor(projection: Projection, day: TestDay, trackId: string): Cell {
  const entry = day.entries.get(trackId);

  if (!entry) return { kind: "none" };

  if (entry.kind === "skipped") return { kind: "skipped", reason: entry.reason };
  const result = projection.results.get(entry.resultId);

  return result && !result.voided ? { kind: "result", result } : { kind: "none" };
}

/**
 * The last recorded result of a track on a counted test day that started before
 * `day`, and whether that test day is the immediately previous counted one.
 */
export function lastResultBefore(
  projection: Projection,
  trackId: string,
  day: Pick<TestDay, "startedAt">,
  counted: readonly TestDay[] = countedTestDays(projection),
): { day: TestDay; result: Result; adjacent: boolean } | null {
  const earlier = counted.filter((entry) => compareHlc(entry.startedAt, day.startedAt) < 0);

  for (let index = earlier.length - 1; index >= 0; index--) {
    const cell = cellFor(projection, earlier[index]!, trackId);

    if (cell.kind === "result")
      return { day: earlier[index]!, result: cell.result, adjacent: index === earlier.length - 1 };
  }

  return null;
}

/** The one definition of change, used by Today, the test-day summary and goal pages. */
export function resultChange(
  projection: Projection,
  trackId: string,
  day: Pick<TestDay, "startedAt">,
  value: number,
  counted: readonly TestDay[] = countedTestDays(projection),
): Change {
  const last = lastResultBefore(projection, trackId, day, counted);

  return last
    ? {
        kind: "delta",
        value: round(value - last.result.value),
        since: last.day.date,
        adjacent: last.adjacent,
      }
    : { kind: "first" };
}

/**
 * Progress of one track from counted test days only: test days in progress and extra
 * test days in a week that already counts are left out. `goal` decides the baseline.
 */
export function trackSummary(
  projection: Projection,
  trackId: string,
  goal: Goal | null,
  counted: readonly TestDay[] = countedTestDays(projection),
): GoalSummary | null {
  const track = projection.tracks.get(trackId);

  if (!track) return null;

  const entries = counted
    .map((day) => ({ day, cell: cellFor(projection, day, track.id) }))
    .filter((entry) => entry.cell.kind !== "none");

  const results = entries.flatMap((entry) =>
    entry.cell.kind === "result" ? [{ day: entry.day, result: entry.cell.result }] : [],
  );

  const { baseline, baselineChange } = goal
    ? resolveBaseline(projection, goal, results, counted)
    : { baseline: null, baselineChange: null };

  const last = entries.at(-1) ?? null;
  const latest = results.at(-1) ?? null;
  const before = latest ? lastResultBefore(projection, track.id, latest.day, counted) : null;
  let change: Change = { kind: "none" };

  if (last?.cell.kind === "skipped") change = { kind: "latest-skipped", reason: last.cell.reason };
  else if (latest)
    change = resultChange(projection, track.id, latest.day, latest.result.value, counted);

  const { name, short } = trackName(projection, track.id);

  return {
    goal,
    track,
    name,
    short,
    entries,
    baseline,
    baselineChange,
    latest: latest?.result ?? null,
    previous: before && { day: before.day, result: before.result },
    change,
  };
}

export function goalSummary(projection: Projection, goal: Goal): GoalSummary | null {
  return trackSummary(projection, goal.trackId, goal);
}

/**
 * The home table: active goals in test order with the most recent counted test days
 * as columns. A test day in progress gets no column until it is completed.
 */
export function goalTable(projection: Projection, columns = 3) {
  const counted = countedTestDays(projection);
  const days = counted.slice(-columns);

  return {
    days,
    rows: activeGoals(projection).flatMap(({ goal, track }) => {
      const summary = trackSummary(projection, track.id, goal, counted);

      return summary
        ? [{ ...summary, goal, cells: days.map((day) => cellFor(projection, day, track.id)) }]
        : [];
    }),
  };
}

export type DistributionRow = {
  trackId: string;
  /** Full sets count 1, half sets 0.5. */
  weighted: number;
  /** Sets of exercises that pay fully onto this goal. */
  full: number;
  /** Sets of exercises that pay half onto this goal. */
  half: number;
  /** Exercises trained in the window that pay onto this goal, with their set counts. */
  exercises: { id: string; name: string; weight: "primary" | "secondary"; sets: number }[];
};

/**
 * Sets per goal over the last N days: a primary contribution counts 1 and a
 * secondary one 0.5. Information only; no thresholds or warnings.
 */
export function trainingDistribution(projection: Projection, today: string, days = 28) {
  const from = addDays(today, -(days - 1));
  const setsPerExercise = new Map<string, number>();

  for (const set of projection.sets.values()) {
    if (set.voided || set.date < from || set.date > today) continue;
    setsPerExercise.set(set.exerciseId, (setsPerExercise.get(set.exerciseId) ?? 0) + 1);
  }

  const rows: DistributionRow[] = activeGoals(projection).map(({ track }) => {
    const exercises = [...setsPerExercise].flatMap(([exerciseId, sets]) => {
      const exercise = projection.exercises.get(exerciseId);
      const weight = exercise?.contributions.get(track.id);

      return exercise && weight ? [{ id: exercise.id, name: exercise.name, weight, sets }] : [];
    });

    const count = (weight: "primary" | "secondary") =>
      exercises.reduce((sum, entry) => sum + (entry.weight === weight ? entry.sets : 0), 0);

    const full = count("primary");
    const half = count("secondary");

    return {
      trackId: track.id,
      weighted: full + half / 2,
      full,
      half,
      exercises: exercises.sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name)),
    };
  });

  return { from, to: today, rows };
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}
