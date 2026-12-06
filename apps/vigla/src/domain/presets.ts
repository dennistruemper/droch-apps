import type { PayloadOf } from "./events.ts";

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
      shortName: "BW squats",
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

export function presetBodyPart(trackId: string) {
  return presets.find((preset) => preset.track.trackId === trackId)?.bodyPart ?? null;
}

export const presetTrackOrder: readonly string[] = presets.map((preset) => preset.track.trackId);

/** Event drafts that seed an empty log; the caller stamps them with HLCs. */
export function presetEvents() {
  return presets.flatMap((preset) => [
    { type: "metric.defined" as const, payload: preset.metric },
    { type: "track.defined" as const, payload: preset.track },
  ]);
}
