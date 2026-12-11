import { trackName, type Envelope, type Projection } from "../domain/index.ts";
import { clockTime, eventLabel, formatValue, monthDay } from "./format.ts";
import { effortText } from "./effort.ts";

/**
 * The sync pill's text. Changes the server refused for good are not pending, so they
 * would otherwise read as "Synced"; they show until the user dismisses the warning.
 */
export function syncLabel(input: {
  status: string;
  pending: number;
  /** Refused changes the user has not dismissed yet. */
  refused: number;
  online: boolean;
}) {
  if (input.status === "signed-out") return "Signed out";

  if (input.status === "outdated-client") return "Update needed";

  const parts = [
    ...(input.pending ? [`${input.pending} unsynced`] : []),
    ...(input.refused ? [`${input.refused} refused`] : []),
  ];

  if (!input.online || input.status === "offline")
    return `Offline · ${parts.length ? parts.join(" · ") : "Synced"}`;

  // The server cannot be reached (e.g. 503): never "Synced", even with nothing pending.
  if (input.status === "backoff") return ["Sync unavailable", ...parts].join(" · ");

  return parts.length ? parts.join(" · ") : "Synced";
}

/** The sync sheet's headline for a sync status. */
export function syncState(status: string, online: boolean) {
  if (status === "signed-out") return "Signed out";

  if (status === "outdated-client") return "Update needed";

  if (!online || status === "offline") return "Offline";

  if (status === "syncing") return "Syncing…";

  return status === "backoff" ? "Sync unavailable, retrying" : "Online";
}

/**
 * The summary of what is on this device. While the server cannot be reached it never
 * claims that everything is synced; the last successful sync is shown next to it.
 */
export function syncSummary(pending: number, refused: number, unavailable = false) {
  const changes = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

  if (pending) return `${changes(pending)} saved on this device, not yet synced.`;

  if (unavailable) return "Nothing waits on this device, but the server cannot be reached.";

  if (refused)
    return `${changes(refused)} the server refused ${refused === 1 ? "is" : "are"} not synced; see below. Everything else is synced.`;

  return "Everything on this device is synced.";
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => !!value && typeof value === "object";

const number = (fields: Fields, key: string) =>
  typeof fields[key] === "number" && Number.isFinite(fields[key]) ? fields[key] : null;

const text = (fields: Fields, key: string) =>
  typeof fields[key] === "string" && fields[key] ? fields[key] : null;

/**
 * What a refused change said, readable enough to enter it again, and for a test result
 * where to enter it again (`reenter`, that test of its test day, also a completed one).
 * The payload is read leniently: a refused event may not match its schema.
 */
export function refusedDetails(event: Envelope, projection: Projection) {
  const fields: Fields = isFields(event.payload) ? event.payload : {};

  const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(event.occurredAt)
    ? `${monthDay(event.occurredAt.slice(0, 10))}, ${clockTime(event.occurredAt)}`
    : "";

  const parts: string[] = [];
  let reenter: string | null = null;

  switch (event.type) {
    case "training.set-logged":
    case "training.set-corrected": {
      const setId = text(fields, "setId");

      const exerciseId =
        text(fields, "exerciseId") ?? (setId ? projection.sets.get(setId)?.exerciseId : null);

      const reps = number(fields, "reps");
      const seconds = number(fields, "seconds");
      const load = number(fields, "loadKg");
      const rpe = number(fields, "rpe");
      const note = text(fields, "note");

      if (exerciseId) parts.push(projection.exercises.get(exerciseId)?.name ?? "Unknown exercise");

      if (reps !== null) parts.push(`${formatValue(reps)} reps`);

      if (seconds !== null) parts.push(`${formatValue(seconds)} s`);

      if (load !== null) parts.push(`${load < 0 ? "−" : "+"}${formatValue(Math.abs(load))} kg`);

      if (rpe !== null) {
        // A logged set names its unit by its amount; a correction may only name the set.
        const unit =
          reps !== null
            ? "reps"
            : seconds !== null
              ? "seconds"
              : ((setId ? projection.sets.get(setId)?.amount.kind : undefined) ??
                (exerciseId ? projection.exercises.get(exerciseId)?.unit : undefined) ??
                null);

        parts.push(effortText(unit, rpe));
      }

      if (note) parts.push(`“${note}”`);
      break;
    }

    case "test.result-recorded":
    case "test.result-corrected":
    case "goal.set":
    case "goal.target-changed": {
      const resultId = text(fields, "resultId");
      const goalId = text(fields, "goalId");

      const trackId =
        text(fields, "trackId") ??
        (resultId ? projection.results.get(resultId)?.trackId : null) ??
        (goalId ? projection.goals.get(goalId)?.trackId : null);

      const value = number(fields, "value");
      const target = number(fields, "target");
      const unit = trackId ? (projection.tracks.get(trackId)?.unit ?? "") : "";

      if (trackId) parts.push(trackName(projection, trackId).name);

      if (value !== null) parts.push(`${formatValue(value)} ${unit}`.trim());

      // Each criterion's score, so a rubric can be scored again as it was.
      const scores = Array.isArray(fields.rubricScores) ? fields.rubricScores : [];
      const rubric = trackId ? (projection.tracks.get(trackId)?.rubric ?? []) : [];

      if (scores.length)
        parts.push(
          scores
            .map((score, index) => `${rubric[index] ?? `Criterion ${index + 1}`} ${String(score)}`)
            .join(", "),
        );

      if (target !== null) parts.push(`target ${formatValue(target)} ${unit}`.trim());

      const testDayId =
        text(fields, "testDayId") ??
        (resultId ? projection.results.get(resultId)?.testDayId : null);

      if (
        event.type.startsWith("test.") &&
        trackId &&
        testDayId &&
        projection.testDays.get(testDayId)?.plannedTrackIds.includes(trackId)
      )
        reenter = `/vigla/test?day=${encodeURIComponent(testDayId)}&test=${encodeURIComponent(trackId)}`;
      break;
    }
  }

  return { title: eventLabel(event.type), date, details: parts.join(" · "), reenter };
}
