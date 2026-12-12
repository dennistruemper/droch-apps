import {
  limits,
  trackKinds,
  type TrackKind,
  type EventDraft,
  type Goal,
  type Projection,
  type Track,
} from "../domain/index.ts";
import { parseNumber, type Checked } from "./form-check.ts";

/** Set a new goal or change the active one; only changed fields become events. */
export function goalEvents(
  input: { trackId: string; target: string; targetDate: string; baselineResultId: string },
  active: Goal | null,
  goalId: string,
  track: Pick<Track, "kind" | "rubric"> | null = null,
): Checked<EventDraft[]> {
  const target = parseNumber(input.target);
  const scoreMax = track?.kind === "score" && track.rubric?.length ? track.rubric.length * 2 : null;

  if (scoreMax !== null) {
    if (!Number.isInteger(target) || target < 1 || target > scoreMax)
      return { ok: false, error: `Choose a target from 1 to ${scoreMax} points.` };
  } else if (track?.kind === "reps") {
    // A reps target is a whole number of reps, at least one.
    if (!/^\d+$/.test(input.target.trim()) || target < 1 || target > limits.resultValue)
      return { ok: false, error: `Enter whole reps from 1 to ${limits.resultValue}.` };
  } else if (
    !input.target.trim() ||
    !Number.isFinite(target) ||
    target <= 0 ||
    target > limits.resultValue
  )
    return { ok: false, error: `Enter a target above 0 and up to ${limits.resultValue}.` };
  const targetDate = input.targetDate || null;
  const baselineResultId = input.baselineResultId || null;

  if (!active)
    return {
      ok: true,
      value: [
        {
          type: "goal.set",
          payload: {
            goalId,
            trackId: input.trackId,
            target,
            ...(targetDate ? { targetDate } : {}),
            ...(baselineResultId ? { baselineResultId } : {}),
          },
        },
      ],
    };

  const changes = {
    ...(active.target === target ? {} : { target }),
    ...(active.targetDate === targetDate ? {} : { targetDate }),
    ...(active.baselineResultId === baselineResultId ? {} : { baselineResultId }),
  };

  return {
    ok: true,
    value: Object.keys(changes).length
      ? [{ type: "goal.target-changed", payload: { goalId: active.id, ...changes } }]
      : [],
  };
}

/** The unit each kind of custom goal is measured in. */
export const trackUnits: Readonly<Record<TrackKind, string>> = {
  reps: "reps",
  duration: "s",
  score: "pts",
};

/**
 * Define a custom goal (metric and track). It joins test days at the end of the
 * fixed order once it has an active goal. Score goals need a rubric.
 */
export function trackEvents(input: {
  trackId: string;
  name: string;
  kind: string;
  protocol: string;
  rubric: readonly string[];
}): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const kind = trackKinds.find((entry) => entry === input.kind);

  if (!kind) return { ok: false, error: "Choose how the goal is measured." };
  const protocol = input.protocol.trim();

  if (protocol.length > limits.note)
    return { ok: false, error: `Keep the test protocol to ${limits.note} characters.` };
  const rubric = input.rubric.map((criterion) => criterion.trim());

  if (kind === "score") {
    if (!rubric.length || rubric.some((criterion) => !criterion))
      return { ok: false, error: "Name every criterion, or remove empty ones." };

    if (rubric.length > limits.rubricCriteria)
      return { ok: false, error: `Use up to ${limits.rubricCriteria} criteria.` };

    if (rubric.some((criterion) => criterion.length > limits.criterion))
      return { ok: false, error: `Keep each criterion to ${limits.criterion} characters.` };
  }

  return {
    ok: true,
    value: [
      { type: "metric.defined", payload: { metricId: input.trackId, name } },
      {
        type: "track.defined",
        payload: {
          trackId: input.trackId,
          metricId: input.trackId,
          variant: "standard",
          kind,
          unit: trackUnits[kind],
          direction: "higher",
          protocol,
          ...(kind === "score" ? { rubric } : {}),
        },
      },
    ],
  };
}

/** Preset goals keep their name and stay; only custom goals are renamed or archived. */
export const isCustomTrack = (trackId: string) => !trackId.startsWith("preset:");

/** Rename a custom goal (its metric). Nothing changes for the same name. */
export function trackRenameEvents(
  projection: Projection,
  trackId: string,
  name: string,
): Checked<EventDraft[]> {
  const track = projection.tracks.get(trackId);

  if (!track || !isCustomTrack(trackId))
    return { ok: false, error: "Only your own goals can be renamed." };
  const trimmed = name.trim();

  if (!trimmed || trimmed.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };

  if (projection.metrics.get(track.metricId)?.name === trimmed) return { ok: true, value: [] };

  return {
    ok: true,
    value: [{ type: "metric.renamed", payload: { metricId: track.metricId, name: trimmed } }],
  };
}

/**
 * Archive a custom goal: it leaves Manage, test days and the focus chips, and its
 * active target retires as abandoned. Its results stay on its goal page.
 */
export function trackArchiveEvents(projection: Projection, trackId: string): Checked<EventDraft[]> {
  const track = projection.tracks.get(trackId);

  if (!track || !isCustomTrack(trackId) || track.archived)
    return { ok: false, error: "Only your own active goals can be archived." };

  const active = [...projection.goals.values()].find(
    (goal) => goal.trackId === trackId && goal.status.kind === "active",
  );

  return {
    ok: true,
    value: [
      ...(active
        ? [
            {
              type: "goal.retired" as const,
              payload: { goalId: active.id, reason: "abandoned" as const },
            },
          ]
        : []),
      { type: "track.archived", payload: { trackId } },
    ],
  };
}
