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

export type PickerEntry = {
  exercise: Exercise;
  /** How it pays onto the group's goal; null outside a goal group. */
  weight: Contribution | null;
  /** The other shown goals it pays onto, full ones first, in test order. */
  otherTrackIds: string[];
};

/**
 * "recent": the last exercises trained; "goal": exercises whose first full (else half)
 * shown goal is `trackId`; "other": exercises without a shown goal; "matches": a search,
 * best matches first.
 */
export type PickerGroup = {
  kind: "recent" | "goal" | "other" | "matches";
  trackId: string | null;
  entries: PickerEntry[];
};

export type ExercisePicker = {
  groups: PickerGroup[];
  /** Whether the session focus or today's equipment narrowed the list. */
  filtered: boolean;
  /** Active exercises the filters left out; "Show all" brings them back. */
  hidden: number;
  /** Exercises matching the search that the filters left out. */
  hiddenMatches: number;
};

/** How many recently trained exercises lead the picker. */
export const recentExercises = 5;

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

/** 0 an exact name, 1 a name that starts with the query, 2 a word that does, 3 any match. */
function matchRank(name: string, query: string) {
  const text = name.toLocaleLowerCase();

  if (text === query) return 0;

  if (text.startsWith(query)) return 1;

  return text.split(/[\s\-–/(),]+/).some((word) => word.startsWith(query)) ? 2 : 3;
}

/**
 * The exercises to pick from for a set. Without `showAll`, only exercises linked to a
 * focus goal (full or half) that today's equipment allows. The recently trained ones
 * lead; the rest appear once each, under their first full (else half) goal in the fixed
 * order, full links before half, recently trained first, then by name. A search lists
 * the matches alone: exact names, then names and then words that start with it.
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

  const trackIds = focused
    ? focus
    : projection.trackOrder.filter((id) => !projection.tracks.get(id)?.archived);

  /** The shown goals an exercise pays onto: full ones first, each in test order. */
  const goalsOf = (exercise: Exercise) =>
    (["primary", "secondary"] as const).flatMap((weight) =>
      trackIds.filter((trackId) => exercise.contributions.get(trackId) === weight),
    );

  const entry = (exercise: Exercise, trackId: string | null): PickerEntry => ({
    exercise,
    weight: trackId ? (exercise.contributions.get(trackId) ?? null) : null,
    otherTrackIds: goalsOf(exercise).filter((id) => id !== trackId),
  });

  const recency = (a: Exercise, b: Exercise) =>
    (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.name.localeCompare(b.name);

  const counts = {
    filtered: !input.showAll && (focused || equipment.active),
    hidden: all.length - allowed.length,
    hiddenMatches: query ? all.filter(matches).length - matching.length : 0,
  };

  if (query) {
    const ranked = [...matching].sort(
      (a, b) => matchRank(a.name, query) - matchRank(b.name, query) || recency(a, b),
    );

    return {
      groups: ranked.length
        ? [{ kind: "matches", trackId: null, entries: ranked.map((item) => entry(item, null)) }]
        : [],
      ...counts,
    };
  }

  const recent = matching
    .filter((exercise) => used.has(exercise.id))
    .sort(recency)
    .slice(0, recentExercises);

  const rest = matching.filter((exercise) => !recent.includes(exercise));
  const home = (exercise: Exercise) => goalsOf(exercise)[0] ?? null;

  const order = (a: PickerEntry, b: PickerEntry) =>
    (a.weight === "secondary" ? 1 : 0) - (b.weight === "secondary" ? 1 : 0) ||
    recency(a.exercise, b.exercise);

  const groups: PickerGroup[] = [
    { kind: "recent", trackId: null, entries: recent.map((item) => entry(item, null)) },
    ...trackIds.map((trackId): PickerGroup => ({
      kind: "goal",
      trackId,
      entries: rest
        .filter((exercise) => home(exercise) === trackId)
        .map((item) => entry(item, trackId))
        .sort(order),
    })),
    {
      kind: "other",
      trackId: null,
      entries: rest
        .filter((exercise) => home(exercise) === null)
        .sort(recency)
        .map((item) => entry(item, null)),
    },
  ];

  return { groups: groups.filter((group) => group.entries.length), ...counts };
}
