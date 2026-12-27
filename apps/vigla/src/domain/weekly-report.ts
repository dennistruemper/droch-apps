import type { Goal, Projection, Result, Track } from "./projection.ts";
import {
  activeGoals,
  addDays,
  countedTestDays,
  goalSummary,
  schedule,
  trackName,
  trainingDistribution,
  weekStart,
  weeksBetween,
  type ScheduleStatus,
} from "./progress.ts";
import { liveSets, minutesBetween, sessionEnd } from "./training.ts";

export type WeekTotals = { sessions: number; sets: number; minutes: number };

export type WeeklyGoalRow = {
  name: string;
  /** Sets per goal; a half contribution counts 0.5. */
  lastWeek: number;
  weekBefore: number;
  average: number;
  /** Only for a goal without a set last week: the last date it was trained, if ever. */
  lastTrained: { date: string | null } | null;
};

export type WeeklyReport = {
  /** Tests a test day covers: every goal with a target. */
  tests: number;
  status: ScheduleStatus;
  lastTestDate: string | null;
  lastWeek: WeekTotals;
  weekBefore: WeekTotals;
  /** How many weeks `average` covers. */
  averageWeeks: number;
  goals: WeeklyGoalRow[];
  /** Start, latest and target per goal; only after a week with a counted test day. */
  results: {
    name: string;
    goal: Goal;
    track: Track;
    baseline: Result | null;
    latest: Result | null;
  }[];
};

/**
 * The weekly email's content for the week before `monday`. The average per goal covers
 * the last two periods between test weeks, or fewer weeks when training started later.
 * It is a mean: the median of a goal trained every few weeks would always be 0.
 */
export function weeklyReport(projection: Projection, monday: string): WeeklyReport {
  const lastDay = addDays(monday, -1);
  const lastMonday = addDays(monday, -7);
  const { everyWeeks, status, lastTestDate } = schedule(projection, monday);

  const sets = [...projection.sets.values()].filter((set) => !set.voided && set.date <= lastDay);
  const firstDate = sets.map((set) => set.date).sort()[0];
  const trainedWeeks = firstDate ? weeksBetween(weekStart(firstDate), monday) : 1;
  const averageWeeks = Math.min(2 * everyWeeks, trainedWeeks);

  const totals = (from: string): WeekTotals => {
    const to = addDays(from, 6);

    const sessions = [...projection.sessions.values()].flatMap((session) => {
      const date = session.startedAt.slice(0, 10);
      const count = date >= from && date <= to ? liveSets(projection, session).length : 0;

      return count
        ? [{ count, minutes: minutesBetween(session.startedAt, sessionEnd(projection, session)) }]
        : [];
    });

    return {
      sessions: sessions.length,
      sets: sessions.reduce((sum, session) => sum + session.count, 0),
      minutes: sessions.reduce((sum, session) => sum + session.minutes, 0),
    };
  };

  const setsPerGoal = (to: string, days: number) =>
    new Map(
      trainingDistribution(projection, to, days).rows.map((row) => [row.trackId, row.weighted]),
    );

  const last = setsPerGoal(lastDay, 7);
  const before = setsPerGoal(addDays(lastDay, -7), 7);
  const period = setsPerGoal(lastDay, averageWeeks * 7);

  const lastTrained = (trackId: string) =>
    sets
      .filter((set) => projection.exercises.get(set.exerciseId)?.contributions.has(trackId))
      .map((set) => set.date)
      .sort()
      .at(-1) ?? null;

  const goals = activeGoals(projection);

  const tested = countedTestDays(projection).some(
    (day) => day.date >= lastMonday && day.date <= lastDay,
  );

  return {
    tests: goals.length,
    status,
    lastTestDate,
    lastWeek: totals(lastMonday),
    weekBefore: totals(addDays(lastMonday, -7)),
    averageWeeks,
    goals: goals.map(({ track }) => {
      const lastWeek = last.get(track.id) ?? 0;

      return {
        name: trackName(projection, track.id).short,
        lastWeek,
        weekBefore: before.get(track.id) ?? 0,
        average: Math.round(((period.get(track.id) ?? 0) / averageWeeks) * 10) / 10,
        lastTrained: lastWeek ? null : { date: lastTrained(track.id) },
      };
    }),
    results: tested
      ? goals.flatMap(({ goal, track }) => {
          const summary = goalSummary(projection, goal);

          return summary
            ? [
                {
                  name: summary.short,
                  goal,
                  track,
                  baseline: summary.baseline,
                  latest: summary.latest,
                },
              ]
            : [];
        })
      : [],
  };
}
