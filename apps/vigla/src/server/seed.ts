import {
  addDays,
  localIso,
  presetEvents,
  presetTrackOrder,
  presets,
  squatFormRubric,
  stampEvents,
  weekStart,
  type DomainEvent,
  type EventDraft,
  type HlcState,
} from "../domain/index.ts";
import type { connectDatabase } from "@repo/shared/database";
import { createEventStore } from "./store.ts";

/**
 * Test-stage scenarios: event logs that put an account into a state worth reviewing.
 * Times are relative to the current ISO week in Europe/Berlin, so a scenario shows
 * the same state on every day of the week it was created in. Only the running session
 * is relative to the moment of creation.
 */
export const testScenarios = [
  {
    id: "test-week",
    title: "Test week",
    description:
      "Two test days four weeks apart and eight weeks of training; this week is a test week, so a test day can start. One goal was reached and replaced by a higher one.",
  },
  {
    id: "overdue",
    title: "Overdue",
    description:
      "Test days 14 and 10 weeks ago, then a missed test week; the next test is overdue. Training continued until last week.",
  },
  {
    id: "running-session",
    title: "Running session",
    description:
      "A training session is running, with Push-ups and Hang as focus and three sets saved. For the set entry, the stopwatch and the exercise search on a phone. The session counts as left open after 12 hours; create a fresh copy then.",
  },
] as const;

export type TestScenarioId = (typeof testScenarios)[number]["id"];

const timeZone = "Europe/Berlin";

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });

/** Minutes Europe/Berlin is ahead of UTC at an instant. */
function offsetMinutes(instant: number) {
  const name = offsetFormat.formatToParts(instant).find((part) => part.type === "timeZoneName");
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name?.value ?? "");

  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

/** The instant of a Berlin wall-clock time on a local date. */
function instantAt(date: string, hour: number, minute = 0) {
  const wall = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60000;
  const first = wall - offsetMinutes(wall) * 60000;

  return wall - offsetMinutes(first) * 60000;
}

function occurredAt(instant: number) {
  return localIso(instant, offsetMinutes(instant));
}

/** Today's local date in Berlin. */
function berlinDate(instant: number) {
  return occurredAt(instant).slice(0, 10);
}

type Timed = { at: number; draft: EventDraft };

type Goal = { key: string; trackId: string; target: number; goalId: string; index: number };

const trackIds: Record<string, string> = Object.fromEntries(
  presets.map((preset) => [preset.track.trackId.replace("preset:", ""), preset.track.trackId]),
);

/** Result per test day index, improving over time; score tracks carry rubric scores. */
const progressions: Record<string, { start: number; step: number; target: number }> = {
  "deep-squat-form": { start: 5, step: 1, target: 9 },
  "deep-squat-hold": { start: 45, step: 15, target: 120 },
  "max-hang": { start: 32, step: 6, target: 60 },
  "push-up-standard": { start: 18, step: 4, target: 30 },
  "bodyweight-squat-standard": { start: 34, step: 7, target: 40 },
  "pull-up-standard": { start: 3, step: 1, target: 8 },
  "horse-stance-hold": { start: 40, step: 12.5, target: 90 },
};

/** Three alternating sessions; each entry is exercise, sets and a base amount. */
const sessionTemplates: readonly { focus: string[]; sets: [string, number, number][] }[] = [
  {
    focus: ["pull-up-standard", "push-up-standard", "max-hang"],
    sets: [
      ["negative-pull-ups", 3, 3],
      ["push-ups", 3, 12],
      ["dead-hang", 2, 25],
      ["scapular-pull-ups", 2, 8],
    ],
  },
  {
    focus: ["bodyweight-squat-standard", "deep-squat-hold", "horse-stance-hold"],
    sets: [
      ["bodyweight-squats", 3, 25],
      ["deep-squat-hold", 2, 40],
      ["horse-stance-hold", 2, 35],
      ["cossack-squat", 2, 6],
    ],
  },
  {
    focus: ["deep-squat-form", "pull-up-standard", "push-up-standard"],
    sets: [
      ["squat-form-practice", 2, 8],
      ["band-assisted-pull-ups", 3, 5],
      ["tempo-push-ups", 3, 8],
      ["wall-sit", 2, 40],
    ],
  },
];

const timedExercises = new Set(["dead-hang", "deep-squat-hold", "horse-stance-hold", "wall-sit"]);

const sessionDays: readonly { weekday: number; hour: number; minute: number }[] = [
  { weekday: 0, hour: 18, minute: 30 },
  { weekday: 2, hour: 18, minute: 30 },
  { weekday: 5, hour: 10, minute: 0 },
];

const shape: Record<TestScenarioId, { testWeeks: number[]; trainingWeeks: [number, number] }> = {
  // Due weeks −8, −4 and 0: this week is due.
  "test-week": { testWeeks: [-8, -4], trainingWeeks: [-8, -1] },
  // Due weeks −14, −10, −6 and −2: −6 missed, overdue since −2.
  overdue: { testWeeks: [-14, -10], trainingWeeks: [-14, -1] },
  "running-session": { testWeeks: [-8, -4], trainingWeeks: [-8, -1] },
};

/**
 * The scenario's events for one user, stamped with HLCs at their own (past) times.
 * `deviceId` must be new for every account: HLC event IDs are unique server-wide.
 */
export function scenarioEvents(
  scenario: TestScenarioId,
  options: { userId: string; deviceId: string; now: number },
): DomainEvent[] {
  const { testWeeks, trainingWeeks } = shape[scenario];
  const thisWeek = weekStart(berlinDate(options.now));
  const monday = (week: number) => addDays(thisWeek, week * 7);
  const timed: Timed[] = [];
  const add = (at: number, draft: EventDraft) => timed.push({ at, draft });

  const start = instantAt(addDays(monday(testWeeks[0]!), -7), 19);

  for (const draft of presetEvents()) add(start, draft);

  const goals = new Map<string, Goal>();

  const setGoal = (at: number, key: string, target: number) => {
    const index = (goals.get(key)?.index ?? 0) + 1;

    const goal = {
      key,
      trackId: trackIds[key]!,
      target,
      goalId: `seed-goal-${key}-${index}`,
      index,
    };

    goals.set(key, goal);
    add(at, {
      type: "goal.set",
      payload: { goalId: goal.goalId, trackId: goal.trackId, target },
    });
  };

  const goalsAt = start + 30 * 60000;

  for (const [key, progression] of Object.entries(progressions))
    setGoal(goalsAt, key, progression.target);

  testWeeks.forEach((week, testIndex) => {
    const date = addDays(monday(week), 1);
    let at = instantAt(date, 18);
    const testDayId = `seed-test-day-${testIndex + 1}`;

    const planned = presetTrackOrder.filter((trackId) =>
      [...goals.values()].some((goal) => goal.trackId === trackId),
    );

    add(at, { type: "test.day-started", payload: { testDayId, plannedTrackIds: planned } });

    for (const trackId of planned) {
      const key = trackId.replace("preset:", "");
      const progression = progressions[key]!;
      const value = progression.start + progression.step * testIndex;
      at += 4 * 60000;
      add(at, {
        type: "test.result-recorded",
        payload: {
          resultId: `seed-result-${testIndex + 1}-${key}`,
          trackId,
          testDayId,
          value,
          protocolRevision: 1,
          ...(key === "deep-squat-form" ? { rubricScores: rubric(value) } : {}),
        },
      });
    }

    at += 2 * 60000;
    add(at, { type: "test.day-completed", payload: { testDayId } });

    // A reached goal is retired and replaced by a higher target, as a user would.
    for (const goal of [...goals.values()]) {
      const progression = progressions[goal.key]!;

      if (progression.start + progression.step * testIndex < goal.target) continue;
      at += 60000;
      add(at, { type: "goal.retired", payload: { goalId: goal.goalId, reason: "reached" } });
      setGoal(at + 1000, goal.key, Math.round(goal.target * 1.375));
    }
  });

  let sessionIndex = 0;

  for (let week = trainingWeeks[0]; week <= trainingWeeks[1]; week++) {
    for (const day of sessionDays) {
      const date = addDays(monday(week), day.weekday);

      const template = sessionTemplates[sessionIndex % sessionTemplates.length]!;
      const sessionId = `seed-session-${sessionIndex + 1}`;
      const growth = week - trainingWeeks[0];
      let at = instantAt(date, day.hour, day.minute);

      add(at, {
        type: "training.session-started",
        payload: { sessionId, focusTrackIds: template.focus.map((key) => trackIds[key]!) },
      });

      template.sets.forEach(([exercise, sets, base], exerciseIndex) => {
        for (let set = 0; set < sets; set++) {
          at += 3 * 60000;
          const timedSet = timedExercises.has(exercise);
          const amount = timedSet ? base + growth * 2.5 : base + Math.floor(growth / 3);
          add(at, {
            type: "training.set-logged",
            payload: {
              setId: `seed-set-${sessionIndex + 1}-${exerciseIndex + 1}-${set + 1}`,
              sessionId,
              exerciseId: `preset:exercise-${exercise}`,
              ...(timedSet ? { seconds: amount } : { reps: amount }),
              ...(set === sets - 1 ? { rpe: 8 } : {}),
            },
          });
        }
      });

      add(at + 5 * 60000, { type: "training.session-finished", payload: { sessionId } });
      sessionIndex++;
    }
  }

  if (scenario === "running-session") addRunningSession(options.now, add);

  timed.sort((a, b) => a.at - b.at);
  let state: HlcState = { wall: 0, counter: 0 };

  return timed.flatMap(({ at, draft }) => {
    const stamped = stampEvents(
      { state, deviceId: options.deviceId, now: at, occurredAt: occurredAt(at) },
      options.userId,
      [draft],
    );

    state = stamped.state;

    return stamped.events;
  });
}

/** Started ten minutes ago; the last set was a minute ago, so its rest is counting. */
function addRunningSession(now: number, add: (at: number, draft: EventDraft) => void) {
  const minutesAgo = (minutes: number) => now - minutes * 60000;
  const sessionId = "seed-session-running";

  add(minutesAgo(10), {
    type: "training.session-started",
    payload: {
      sessionId,
      focusTrackIds: [trackIds["push-up-standard"]!, trackIds["max-hang"]!],
    },
  });

  const sets = [
    { minutes: 7, exercise: "push-ups", amount: { reps: 15 } },
    { minutes: 4, exercise: "push-ups", amount: { reps: 12 } },
    { minutes: 1, exercise: "dead-hang", amount: { seconds: 45 } },
  ];

  sets.forEach(({ minutes, exercise, amount }, index) =>
    add(minutesAgo(minutes), {
      type: "training.set-logged",
      payload: {
        setId: `seed-set-running-${index + 1}`,
        sessionId,
        exerciseId: `preset:exercise-${exercise}`,
        ...amount,
      },
    }),
  );
}

/** Rubric scores (each 0–2) that add up to the total. */
function rubric(total: number) {
  return squatFormRubric.map((_, index) => {
    const left = total - index * 2;

    return left >= 2 ? 2 : left >= 1 ? 1 : 0;
  });
}

function isScenario(id: string): id is TestScenarioId {
  return testScenarios.some((scenario) => scenario.id === id);
}

/** Writes a scenario through the same validated path as sync; refusals throw. */
export function createTestSeeder(
  db: ReturnType<typeof connectDatabase>["db"],
  options: { now?: () => number; deviceId: () => string },
) {
  const now = options.now ?? Date.now;
  const store = createEventStore(db, { now });

  return (scenario: string, userId: string) => {
    if (!isScenario(scenario)) throw new Error(`Unknown Vigla scenario ${scenario}`);
    const events = scenarioEvents(scenario, { userId, deviceId: options.deviceId(), now: now() });
    const outcome = store.push(userId, events);

    if (outcome.rejected.length)
      throw new Error(`Vigla refused ${outcome.rejected.length} seeded events`);

    return events.length;
  };
}

/** Vigla's entry for the test accounts page, registered with the app. */
export const testAccounts = { scenarios: testScenarios, createSeeder: createTestSeeder };
