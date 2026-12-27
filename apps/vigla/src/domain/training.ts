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
  /** The latest set of it that is not voided. */
  lastSet: TrainingSet | null;
};

/**
 * "recent": exercises of this session and the ones before it; "goal": exercises whose first full (else half)
 * shown goal is `trackId`; "other": exercises without a shown goal; "matches": a search,
 * best matches first; "outside": matches that the focus or today's equipment leaves out.
 */
export type PickerGroup = {
  kind: "recent" | "goal" | "other" | "matches" | "outside";
  trackId: string | null;
  entries: PickerEntry[];
};

export type ExercisePicker = {
  groups: PickerGroup[];
  /** Whether the session focus, or today's equipment, narrows the list. */
  byFocus: boolean;
  byEquipment: boolean;
  /** Active exercises the filters left out; "Show all" brings them back. */
  hidden: number;
};

/** Exercises of this session and this many before it lead the picker: a three-day split. */
export const recentSessionsBefore = 2;

/**
 * The exercises of a session and of the ones trained before it, apart. Sessions without
 * sets do not count. Without a session, such as while logging a past one, only the
 * latest ones count, one more of them.
 */
function recentlyTrained(projection: Projection, sessionId: string | null) {
  const current = sessionId ? projection.sessions.get(sessionId) : undefined;

  const exercisesOf = (session: Session) =>
    liveSets(projection, session).map((set) => set.exerciseId);

  const before = [...projection.sessions.values()]
    .filter(
      (session) =>
        session !== current &&
        (!current || Date.parse(session.startedAt) <= Date.parse(current.startedAt)) &&
        liveSets(projection, session).length > 0,
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, current ? recentSessionsBefore : recentSessionsBefore + 1);

  return {
    current: new Set(current ? exercisesOf(current) : []),
    before: new Set(before.flatMap(exercisesOf)),
  };
}

/** The latest set of each exercise, from sets that are not voided. */
export function lastSets(projection: Projection): ReadonlyMap<string, TrainingSet> {
  const latest = new Map<string, TrainingSet>();

  for (const set of projection.sets.values()) {
    if (set.voided) continue;
    const known = latest.get(set.exerciseId);

    // Sets come in logging order, so a tie goes to the later one.
    if (!known || Date.parse(set.loggedAt) >= Date.parse(known.loggedAt))
      latest.set(set.exerciseId, set);
  }

  return latest;
}

/** Without a letter there is nothing to search for yet, so the list stays as it is. */
export const isExerciseSearch = (query: string) => /\p{L}/u.test(query);

const wordsOf = (text: string) => text.split(/[\s\-–/(),]+/).filter(Boolean);

/** Edits (a letter added, dropped, changed or two swapped) from `typed` to the closest start of `word`. */
function prefixDistance(typed: string, word: string) {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: word.length + 1 }, (_, index) => index);

  for (let i = 1; i <= typed.length; i++) {
    const row = [i];

    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1];
      let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (same ? 0 : 1));

      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1])
        cost = Math.min(cost, beforePrevious[j - 2]! + 1);
      row.push(cost);
    }

    beforePrevious = previous;
    previous = row;
  }

  return Math.min(...previous);
}

/** Every typed word starts a word of the name, allowing one typo from four letters on. */
function matchesWithTypo(name: string, query: string) {
  const words = wordsOf(name.toLocaleLowerCase());

  return wordsOf(query).every((typed) =>
    words.some((word) => prefixDistance(typed, word) <= (typed.length < 4 ? 0 : 1)),
  );
}

/** Every typed word is part of the name, in any order. */
function matchesWords(name: string, query: string) {
  const text = name.toLocaleLowerCase();

  return wordsOf(query).every((typed) => text.includes(typed));
}

/** 0 an exact name, 1 a name that starts with the query, 2 a word that does, 3 any match. */
function matchRank(name: string, query: string) {
  const text = name.toLocaleLowerCase();

  if (text === query) return 0;

  if (text.startsWith(query)) return 1;

  return wordsOf(text).some((word) => word.startsWith(query)) ? 2 : 3;
}

/**
 * The exercises to pick from for a set. Without `showAll`, only exercises linked to a
 * focus goal (full or half) that today's equipment allows. The exercises of this session
 * and the two before it lead whatever the focus is, those of earlier sessions only if
 * today's equipment allows them; the rest appear once each, under their first full (else half) goal in the fixed
 * order, full links before half, recently trained first, then by name. A search lists
 * the matches alone: exact names, then names and then words that start with it. It looks
 * through all exercises; matches outside the filters follow in their own group. Only a
 * search without any match allows for a typo.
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
    /** The session the set belongs to; "Recent" looks back from it. */
    sessionId?: string | null;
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

  const query = isExerciseSearch(input.query) ? input.query.trim().toLocaleLowerCase() : "";
  const used = lastSets(projection);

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
    lastSet: used.get(exercise.id) ?? null,
  });

  const usedAt = (exercise: Exercise) => Date.parse(used.get(exercise.id)?.loggedAt ?? "") || 0;

  const recency = (a: Exercise, b: Exercise) =>
    usedAt(b) - usedAt(a) || a.name.localeCompare(b.name);

  const trained = recentlyTrained(projection, input.sessionId ?? null);
  const usable = new Set(input.showAll ? all : equipment.shown);

  const recent = all
    .filter(
      (exercise) =>
        trained.current.has(exercise.id) ||
        (trained.before.has(exercise.id) && usable.has(exercise)),
    )
    .sort(recency);

  const inside = new Set([...allowed, ...recent]);

  const counts = {
    byFocus: focused,
    byEquipment: !input.showAll && equipment.active,
    hidden: all.length - inside.size,
  };

  if (query) {
    const literal = all.filter((exercise) => matchesWords(exercise.name, query));

    const matching = literal.length
      ? literal
      : all.filter((exercise) => matchesWithTypo(exercise.name, query));

    const ranked = matching
      .sort((a, b) => matchRank(a.name, query) - matchRank(b.name, query) || recency(a, b))
      .map((item) => entry(item, null));

    const groups: PickerGroup[] = [
      {
        kind: "matches",
        trackId: null,
        entries: ranked.filter((item) => inside.has(item.exercise)),
      },
      {
        kind: "outside",
        trackId: null,
        entries: ranked.filter((item) => !inside.has(item.exercise)),
      },
    ];

    return { groups: groups.filter((group) => group.entries.length), ...counts };
  }

  const rest = allowed.filter((exercise) => !recent.includes(exercise));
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
