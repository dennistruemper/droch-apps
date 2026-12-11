import type { EquipmentKind, EventDraft, ExerciseUnit, PayloadOf } from "./events.ts";
import type { Contribution, Projection } from "./projection.ts";

type Preset = {
  metric: PayloadOf<"metric.defined">;
  track: PayloadOf<"track.defined">;
  bodyPart: "lower" | "upper";
};

export const squatFormRubric = [
  "Heels stay down",
  "Hip below knee",
  "Neutral spine",
  "Knees track over toes",
  "Relaxed for 10 s",
];

/**
 * The seven initial tracks in the fixed, interleaved test order (lower and upper
 * body alternate). Deterministic IDs make seeding on two devices collapse.
 */
export const presets: readonly Preset[] = [
  {
    metric: {
      metricId: "preset:deep-squat-form",
      name: "Deep squat form",
      shortName: "Squat form",
    },
    track: {
      trackId: "preset:deep-squat-form",
      metricId: "preset:deep-squat-form",
      variant: "standard",
      kind: "score",
      unit: "pts",
      direction: "higher",
      protocol:
        "Feet hip-width, arms forward. Descend to full depth and stay 10 s. Score each criterion 0 (no), 1 (partly) or 2 (yes).",
      rubric: squatFormRubric,
    },
    bodyPart: "lower",
  },
  {
    metric: { metricId: "preset:hang", name: "Max hang", shortName: "Hang" },
    track: {
      trackId: "preset:max-hang",
      metricId: "preset:hang",
      variant: "standard",
      kind: "duration",
      unit: "s",
      direction: "higher",
      protocol:
        "Overhand grip, shoulder width, feet off the floor, active shoulders. Time stops when the grip releases.",
    },
    bodyPart: "upper",
  },
  {
    metric: {
      metricId: "preset:deep-squat-hold",
      name: "Deep squat hold",
      shortName: "Squat hold",
    },
    track: {
      trackId: "preset:deep-squat-hold",
      metricId: "preset:deep-squat-hold",
      variant: "standard",
      kind: "duration",
      unit: "s",
      direction: "higher",
      protocol:
        "Heels down, hip below knee, hands free. Time stops when the hip rises above the knee or a heel lifts.",
    },
    bodyPart: "lower",
  },
  {
    metric: { metricId: "preset:pull-up", name: "Max pull-ups", shortName: "Pull-ups" },
    track: {
      trackId: "preset:pull-up-standard",
      metricId: "preset:pull-up",
      variant: "standard",
      kind: "reps",
      unit: "reps",
      direction: "higher",
      protocol: "Dead hang start, chin over bar, full lockout, no kipping.",
    },
    bodyPart: "upper",
  },
  {
    metric: {
      metricId: "preset:horse-stance",
      name: "Horse stance hold",
      shortName: "Horse stance",
    },
    track: {
      trackId: "preset:horse-stance-hold",
      metricId: "preset:horse-stance",
      variant: "standard",
      kind: "duration",
      unit: "s",
      direction: "higher",
      protocol:
        "Feet twice shoulder width, toes forward, thighs parallel to the floor. Time stops when the hips rise.",
    },
    bodyPart: "lower",
  },
  {
    metric: { metricId: "preset:push-up", name: "Max push-ups", shortName: "Push-ups" },
    track: {
      trackId: "preset:push-up-standard",
      metricId: "preset:push-up",
      variant: "standard",
      kind: "reps",
      unit: "reps",
      direction: "higher",
      protocol:
        "Hands under shoulders, chest to fist height, full lockout, body straight. The set ends at a 2 s pause.",
    },
    bodyPart: "upper",
  },
  {
    metric: {
      metricId: "preset:bodyweight-squat",
      name: "Max bodyweight squats",
      shortName: "Squats",
    },
    track: {
      trackId: "preset:bodyweight-squat-standard",
      metricId: "preset:bodyweight-squat",
      variant: "standard",
      kind: "reps",
      unit: "reps",
      direction: "higher",
      protocol: "Hip below knee, full stand at the top, continuous. The set ends at a 2 s pause.",
    },
    bodyPart: "lower",
  },
];

/**
 * The current short label of a preset metric. Short labels are display text that the
 * user cannot edit, so the catalogue wins over the one stored when the log was seeded.
 */
export function presetShortName(metricId: string) {
  return presets.find((preset) => preset.metric.metricId === metricId)?.metric.shortName ?? null;
}

export function presetBodyPart(trackId: string) {
  return presets.find((preset) => preset.track.trackId === trackId)?.bodyPart ?? null;
}

export const presetTrackOrder: readonly string[] = presets.map((preset) => preset.track.trackId);

const goal = {
  squatForm: "preset:deep-squat-form",
  squatHold: "preset:deep-squat-hold",
  hang: "preset:max-hang",
  pushUps: "preset:push-up-standard",
  bwSquats: "preset:bodyweight-squat-standard",
  pullUps: "preset:pull-up-standard",
  horseStance: "preset:horse-stance-hold",
} as const;

type GoalKey = keyof typeof goal;

const goalKeys: readonly GoalKey[] = [
  "squatForm",
  "squatHold",
  "hang",
  "pushUps",
  "bwSquats",
  "pullUps",
  "horseStance",
];

type ExercisePreset = {
  id: string;
  name: string;
  /** Goals the exercise pays onto: "primary" is shown as full, "secondary" as half. */
  goals: Partial<Record<GoalKey, Contribution>>;
  /** All of the groups, one of each; `[]` is floor only. */
  equipment: EquipmentKind[][];
  /** Holds, hangs, stretches and carries are timed; everything else counts reps. */
  unit: ExerciseUnit;
};

const full = "primary" as const;
const half = "secondary" as const;

function exercise(
  name: string,
  goals: ExercisePreset["goals"],
  equipment: EquipmentKind[][] = [],
  unit: ExerciseUnit = "reps",
): ExercisePreset {
  const slug = name
    .toLowerCase()
    .replaceAll("'", "")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");

  return { id: `preset:exercise-${slug}`, name, goals, equipment, unit };
}

/**
 * Exercises shipped with the app, with the goals they pay onto and the equipment
 * they need. Every test movement is among them, linked fully to its own goal.
 */
export const exercisePresets: readonly ExercisePreset[] = [
  exercise("Squat form practice", { squatForm: full }),
  exercise("Deep squat hold", { squatForm: half, squatHold: full }, [], "seconds"),
  exercise(
    "Assisted deep squat hold",
    { squatForm: full, squatHold: full },
    [["door-frame", "rings-trx"]],
    "seconds",
  ),
  exercise("Goblet squat", { squatForm: full, squatHold: half, bwSquats: half }, [
    ["kettlebell", "dumbbell"],
  ]),
  exercise("Squat to box", { squatForm: full }, [["box-bench-chair"]]),
  exercise("Wall-facing squat", { squatForm: full }, [["wall"]]),
  exercise("Heel-elevated squat", { squatForm: full, squatHold: half }, [["heel-wedge"]]),
  exercise("Tempo squat", { squatForm: full, bwSquats: half }),
  exercise("Knee-to-wall ankle rocks", { squatForm: full, squatHold: half }, [["wall"]]),
  exercise(
    "Elevated calf stretch",
    { squatForm: full, squatHold: half },
    [["wall", "heel-wedge"]],
    "seconds",
  ),
  exercise("90/90 hip switches", { squatForm: full, squatHold: half, horseStance: half }),
  exercise("Frog stretch", { squatForm: full, squatHold: half, horseStance: half }, [], "seconds"),
  exercise("Cossack squat", { squatForm: full, squatHold: half, horseStance: half }),
  exercise("Dead hang", { hang: full, pullUps: half }, [["pull-up-bar"]], "seconds"),
  exercise("Scapular pull-ups", { hang: half, pullUps: full }, [["pull-up-bar"]]),
  exercise("One-arm assisted hang", { hang: full }, [["pull-up-bar"]], "seconds"),
  exercise("Towel hang", { hang: full }, [["pull-up-bar"], ["towel"]], "seconds"),
  exercise("Flexed-arm hang", { hang: full, pullUps: half }, [["pull-up-bar"]], "seconds"),
  exercise("Negative pull-ups", { hang: half, pullUps: full }, [["pull-up-bar"]]),
  exercise("Farmer's carry", { hang: full }, [["kettlebell", "dumbbell"]], "seconds"),
  exercise("Pull-ups", { pullUps: full }, [["pull-up-bar"]]),
  exercise("Chin-ups", { pullUps: full }, [["pull-up-bar"]]),
  exercise("Band-assisted pull-ups", { pullUps: full }, [["pull-up-bar"], ["band"]]),
  exercise("Australian rows", { pullUps: full }, [["low-bar", "rings-trx"]]),
  exercise("Push-ups", { pushUps: full }),
  exercise("Tempo push-ups", { pushUps: full }),
  exercise("Incline push-ups", { pushUps: full }, [["box-bench-chair", "wall"]]),
  exercise("Decline push-ups", { pushUps: full }, [["box-bench-chair"]]),
  exercise("Pike push-ups", { pushUps: full }),
  exercise("Push-up plank hold", { pushUps: full }, [], "seconds"),
  exercise("Dips", { pushUps: full }, [["dip-bars", "box-bench-chair"]]),
  exercise("Plank", { pushUps: half, horseStance: half }, [], "seconds"),
  exercise("Bodyweight squats", { bwSquats: full }),
  exercise("Jump squats", { bwSquats: full }),
  exercise("Lunges", { bwSquats: full }),
  exercise("Step-ups", { bwSquats: full }, [["box-bench-chair"]]),
  exercise("Bulgarian split squat", { bwSquats: full, horseStance: half }, [["box-bench-chair"]]),
  exercise("Wall sit", { bwSquats: half, horseStance: full }, [["wall"]], "seconds"),
  exercise("Horse stance hold", { horseStance: full }, [], "seconds"),
  exercise("Sumo squat with pause", { horseStance: full }),
  exercise("Isometric split squat hold", { horseStance: full }, [], "seconds"),
];

/**
 * The unit of a preset exercise, for definitions written before exercises had a
 * unit. Null for the user's own exercises.
 */
export function presetExerciseUnit(exerciseId: string): ExerciseUnit | null {
  return exercisePresets.find((preset) => preset.id === exerciseId)?.unit ?? null;
}

/** Event drafts that seed an empty log; the caller stamps them with HLCs. */
export function presetEvents(): EventDraft[] {
  return missingPresetEvents(null);
}

/**
 * Drafts for every preset the log does not have yet, so existing logs receive presets
 * added in later versions. Archived or renamed presets exist and are not recreated; a
 * preset exercise is skipped when the user already has an exercise with its name.
 * Links are seeded only together with a new exercise, so a removed link stays removed.
 */
export function missingPresetEvents(projection: Projection | null): EventDraft[] {
  const drafts: EventDraft[] = [];

  for (const preset of presets) {
    if (!projection?.metrics.has(preset.metric.metricId))
      drafts.push({ type: "metric.defined", payload: preset.metric });

    if (!projection?.tracks.has(preset.track.trackId))
      drafts.push({ type: "track.defined", payload: preset.track });
  }

  const names = new Set(
    [...(projection?.exercises.values() ?? [])].map((entry) => entry.name.toLowerCase()),
  );

  for (const preset of exercisePresets) {
    if (projection?.exercises.has(preset.id) || names.has(preset.name.toLowerCase())) continue;
    drafts.push({
      type: "exercise.defined",
      payload: {
        exerciseId: preset.id,
        name: preset.name,
        equipment: preset.equipment,
        unit: preset.unit,
      },
    });

    for (const key of goalKeys) {
      const weight = preset.goals[key];

      if (weight)
        drafts.push({
          type: "exercise.contribution-set",
          payload: { exerciseId: preset.id, trackId: goal[key], weight },
        });
    }
  }

  return drafts;
}
