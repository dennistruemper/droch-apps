import { filterExercises } from "./equipment.ts";
import type { Contribution, Exercise, Projection, Session, TrainingSet } from "./projection.ts";

/** An open session older than this is offered Finish (at its last set) or Discard. */
export const staleSessionHours = 12;

export type OpenSession = {
  session: Session;
  /** Its sets that are not voided, in logging order. */
  sets: TrainingSet[];
  /** Started more than `staleSessionHours` ago. */
  stale: boolean;
};

/** A session's sets without voided ones, in logging order. */
export function liveSets(projection: Projection, session: Session): TrainingSet[] {
  return session.setIds.flatMap((id) => {
    const set = projection.sets.get(id);

    return set && !set.voided ? [set] : [];
  });
}

/**
 * The running session: the latest unfinished one by HLC. Only one runs at a time;
 * another unfinished session (two devices starting offline) waits until this one
 * is finished or discarded and then comes up, usually as stale.
 */
export function openSession(projection: Projection, now: number): OpenSession | null {
  let latest: Session | null = null;

  for (const session of projection.sessions.values()) if (!session.finishedAt) latest = session;

  if (!latest) return null;

  return {
    session: latest,
    sets: liveSets(projection, latest),
    stale: now - Date.parse(latest.startedAt) > staleSessionHours * 3600000,
  };
}

/**
 * When a session ended: its finish, or for one never finished its last set (or its
 * start without sets). An unfinished session never runs on in charts or lists.
 */
export function sessionEnd(projection: Projection, session: Session) {
  return session.finishedAt ?? liveSets(projection, session).at(-1)?.loggedAt ?? session.startedAt;
}

/** Whole minutes between two domain times, never negative. */
export function minutesBetween(from: string, to: string | number) {
  const end = typeof to === "number" ? to : Date.parse(to);

  return Math.max(0, Math.round((end - Date.parse(from)) / 60000));
}

export type PickerEntry = { exercise: Exercise; weight: Contribution | null };

/** Exercises under one goal; `trackId` null collects exercises without a shown goal. */
export type PickerGroup = { trackId: string | null; entries: PickerEntry[] };

export type ExercisePicker = {
  groups: PickerGroup[];
  /** Whether the session focus or today's equipment narrowed the list. */
  filtered: boolean;
  /** Active exercises the filters left out; "Show all" brings them back. */
  hidden: number;
  /** Exercises matching the search that the filters left out. */
  hiddenMatches: number;
};

/** When each exercise was last trained, from sets that are not voided. */
function lastUsed(projection: Projection) {
  const used = new Map<string, number>();

  for (const set of projection.sets.values()) {
    if (set.voided) continue;
    const time = Date.parse(set.loggedAt);

    if (time > (used.get(set.exerciseId) ?? Number.NEGATIVE_INFINITY))
      used.set(set.exerciseId, time);
  }

  return used;
}

/**
 * The exercises to pick from for a set. Without `showAll`, only exercises linked to a
 * focus goal (full or half) that today's equipment allows. Grouped by goal in the
 * fixed order, full links before half, recently trained first, then by name.
 * `ignoreEquipment` drops the equipment filter (a past session was not trained with
 * today's equipment).
 */
export function exercisePicker(
  projection: Projection,
  input: {
    today: string;
    focusTrackIds: readonly string[];
    showAll: boolean;
    query: string;
    ignoreEquipment?: boolean;
  },
): ExercisePicker {
  const filter = filterExercises(projection, input.today);
  const all = [...filter.shown, ...filter.hidden];

  const equipment = input.ignoreEquipment
    ? { active: false, shown: all }
    : { active: filter.active, shown: filter.shown };

  const focus = projection.trackOrder.filter((id) => input.focusTrackIds.includes(id));
  const focused = !input.showAll && focus.length > 0;

  const allowed = input.showAll
    ? all
    : equipment.shown.filter(
        (exercise) => !focused || focus.some((trackId) => exercise.contributions.has(trackId)),
      );

  const query = input.query.trim().toLocaleLowerCase();
  const matches = (exercise: Exercise) => exercise.name.toLocaleLowerCase().includes(query);
  const matching = query ? allowed.filter(matches) : allowed;

  const used = lastUsed(projection);

  const order = (a: PickerEntry, b: PickerEntry) =>
    (a.weight === "secondary" ? 1 : 0) - (b.weight === "secondary" ? 1 : 0) ||
    (used.get(b.exercise.id) ?? 0) - (used.get(a.exercise.id) ?? 0) ||
    a.exercise.name.localeCompare(b.exercise.name);

  const trackIds = focused
    ? focus
    : projection.trackOrder.filter((id) => !projection.tracks.get(id)?.archived);

  const grouped = new Set<string>();

  const groups: PickerGroup[] = trackIds.map((trackId) => ({
    trackId,
    entries: matching
      .flatMap((exercise): PickerEntry[] => {
        const weight = exercise.contributions.get(trackId);

        if (!weight) return [];
        grouped.add(exercise.id);

        return [{ exercise, weight }];
      })
      .sort(order),
  }));

  const rest = matching
    .filter((exercise) => !grouped.has(exercise.id))
    .map((exercise) => ({ exercise, weight: null }))
    .sort(order);

  return {
    groups: [...groups, { trackId: null, entries: rest }].filter((group) => group.entries.length),
    filtered: !input.showAll && (focused || equipment.active),
    hidden: all.length - allowed.length,
    hiddenMatches: query ? all.filter(matches).length - matching.length : 0,
  };
}
