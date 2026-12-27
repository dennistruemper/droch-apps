import { compareHlc, type Hlc } from "./hlc.ts";
import { localDate, type Envelope } from "./envelope.ts";
import {
  upcast,
  type DomainEvent,
  type EquipmentKind,
  type ExerciseUnit,
  type PayloadOf,
} from "./events.ts";
import { presetTrackOrder } from "./presets.ts";

export type TrackKind = PayloadOf<"track.defined">["kind"];

export type Metric = { id: string; name: string; shortName: string | null; archived: boolean };

export type Revision = {
  revision: number;
  protocol: string;
  rubric: string[] | null;
  date: string;
};

export type Track = {
  id: string;
  metricId: string;
  variant: string;
  kind: TrackKind;
  unit: string;
  direction: "higher" | "lower";
  protocol: string;
  rubric: string[] | null;
  revision: number;
  revisions: Revision[];
  archived: boolean;
};

export type GoalStatus =
  | { kind: "active" }
  | { kind: "retired"; reason: "reached" | "abandoned" | "replaced"; date: string }
  | { kind: "voided" };

export type Goal = {
  id: string;
  trackId: string;
  target: number;
  targetDate: string | null;
  baselineResultId: string | null;
  setOn: string;
  setAt: Hlc;
  status: GoalStatus;
};

export type Contribution = "primary" | "secondary";

export type Exercise = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  contributions: ReadonlyMap<string, Contribution>;
  /** All of the groups, one kind of each; `[]` needs only the floor. */
  equipment: readonly (readonly EquipmentKind[])[];
  /** What its sets record. */
  unit: ExerciseUnit;
};

/** One of the user's own pieces of equipment, e.g. "Kettlebell" with 10 kg. */
export type EquipmentItem = {
  id: string;
  kind: EquipmentKind;
  name: string;
  loadKg: number | null;
};

/** A named set of the user's equipment, e.g. "Gym". Removed items are left out. */
export type EquipmentPreset = { id: string; name: string; equipmentIds: readonly string[] };

/** The latest "today I have…" selection and the local date it was made. */
export type EquipmentSelection = {
  date: string;
  equipmentIds: readonly string[];
  presetId: string | null;
  /** Only exercises that need nothing but the floor; selects no items. */
  floorOnly: boolean;
};

export type TestEntry = { kind: "result"; resultId: string } | { kind: "skipped"; reason: string };

export type TestDay = {
  id: string;
  date: string;
  startedAt: Hlc;
  plannedTrackIds: string[];
  entries: ReadonlyMap<string, TestEntry>;
  completed: boolean;
  /** Abandoned before completion: it frees its week and counts for nothing. */
  discarded: boolean;
};

export type ResultVersion = {
  at: Hlc;
  value: number;
  attempts: number | null;
  rubricScores: number[] | null;
  notes: string | null;
};

export type Result = ResultVersion & {
  id: string;
  trackId: string;
  testDayId: string;
  protocolRevision: number;
  date: string;
  history: ResultVersion[];
  voided: { reason: string | null } | null;
};

export type Session = {
  id: string;
  startedAt: string;
  /** False for a past session logged without a start time; its clock time is made up. */
  timeKnown: boolean;
  finishedAt: string | null;
  notes: string | null;
  /** Goals the session focuses on; the last change by HLC wins. */
  focusTrackIds: readonly string[];
  setIds: string[];
};

export type TrainingSet = {
  id: string;
  sessionId: string;
  exerciseId: string;
  amount: { kind: "reps"; reps: number } | { kind: "seconds"; seconds: number };
  loadKg: number | null;
  rpe: number | null;
  note: string | null;
  date: string;
  /** Domain time the set was logged. */
  loggedAt: string;
  edited: boolean;
  voided: boolean;
};

export type CadenceChange = {
  id: string;
  /** Local date of the change; the new grid applies from this date's ISO week. */
  date: string;
  everyWeeks: number;
  /** A due week of the new grid (Monday). */
  anchorWeek: string;
};

export type Projection = {
  metrics: ReadonlyMap<string, Metric>;
  tracks: ReadonlyMap<string, Track>;
  /** Fixed test order: presets first, then other tracks in definition order. */
  trackOrder: readonly string[];
  goals: ReadonlyMap<string, Goal>;
  exercises: ReadonlyMap<string, Exercise>;
  /** The user's equipment, without removed items. */
  equipment: ReadonlyMap<string, EquipmentItem>;
  equipmentPresets: ReadonlyMap<string, EquipmentPreset>;
  /** The last selection by HLC; removed items and presets are left out. */
  equipmentSelection: EquipmentSelection | null;
  /** Every cadence change in HLC order; each applies from the week of its own date. */
  cadenceChanges: readonly CadenceChange[];
  /** Whether the user wants the weekly email; the last edit by HLC wins. */
  weeklyMail: boolean;
  testDays: ReadonlyMap<string, TestDay>;
  results: ReadonlyMap<string, Result>;
  sessions: ReadonlyMap<string, Session>;
  sets: ReadonlyMap<string, TrainingSet>;
  /** Events this build cannot read (newer type or version); kept, never dropped. */
  unknown: readonly Envelope[];
  /** Known events that point at entities which do not exist. */
  orphans: readonly DomainEvent[];
};

/** Sort by HLC and drop duplicate IDs; the same set of events always gives one order. */
export function canonicalOrder(events: readonly Envelope[]) {
  const unique = new Map<string, Envelope>();

  for (const event of events) if (!unique.has(event.id)) unique.set(event.id, event);

  return [...unique.values()].sort((a, b) => compareHlc(a.id, b.id));
}

/**
 * Fold events in HLC order into the read model. Never throws: definitions and
 * corrections resolve by last edit (HLC), voids always win, facts are all kept.
 */
export function project(events: readonly Envelope[]): Projection {
  const metrics = new Map<string, Metric>();
  const tracks = new Map<string, Track>();
  const definitionOrder: string[] = [];
  const goals = new Map<string, Goal>();
  const exercises = new Map<string, Exercise & { contributions: Map<string, Contribution> }>();
  const testDays = new Map<string, TestDay & { entries: Map<string, TestEntry> }>();
  const results = new Map<string, Result>();
  const sessions = new Map<string, Session>();
  const discardedSessions = new Set<string>();
  const sets = new Map<string, TrainingSet>();
  const unknown: Envelope[] = [];
  const orphans: DomainEvent[] = [];
  const cadenceChanges: CadenceChange[] = [];
  const equipment = new Map<string, EquipmentItem>();
  const equipmentPresets = new Map<string, EquipmentPreset>();
  // Removal is final: a later add or change for the same ID changes nothing.
  const removedEquipment = new Set<string>();
  const removedPresets = new Set<string>();
  let equipmentSelection: EquipmentSelection | null = null;
  let weeklyMail = false;

  for (const raw of canonicalOrder(events)) {
    const event = upcast(raw);

    if (!event) {
      unknown.push(raw);
      continue;
    }

    const date = localDate(event.occurredAt);
    const orphan = () => orphans.push(event);

    switch (event.type) {
      case "metric.defined":
        // Only the first definition creates a metric; later ones (e.g. presets seeded
        // on two devices) change nothing. Renames are explicit events.
        if (!metrics.has(event.payload.metricId))
          metrics.set(event.payload.metricId, {
            id: event.payload.metricId,
            name: event.payload.name,
            shortName: event.payload.shortName ?? null,
            archived: false,
          });
        break;

      case "metric.renamed": {
        const metric = metrics.get(event.payload.metricId);

        if (metric) metrics.set(metric.id, { ...metric, name: event.payload.name });
        else orphan();
        break;
      }

      case "metric.archived": {
        const metric = metrics.get(event.payload.metricId);

        if (metric) metrics.set(metric.id, { ...metric, archived: true });
        else orphan();
        break;
      }

      case "track.defined": {
        const { trackId, rubric, ...definition } = event.payload;

        // Only the first definition creates a track; a repeat (e.g. presets seeded on
        // two devices) changes nothing. Protocol changes are explicit revisions.
        if (tracks.has(trackId)) break;
        definitionOrder.push(trackId);
        tracks.set(trackId, {
          ...definition,
          id: trackId,
          rubric: rubric ?? null,
          revision: 1,
          revisions: [{ revision: 1, protocol: definition.protocol, rubric: rubric ?? null, date }],
          archived: false,
        });
        break;
      }

      case "track.protocol-revised": {
        const track = tracks.get(event.payload.trackId);

        if (!track) {
          orphan();
          break;
        }

        const rubric = event.payload.rubric ?? track.rubric;
        const revision = track.revision + 1;
        tracks.set(track.id, {
          ...track,
          protocol: event.payload.protocol,
          rubric,
          revision,
          revisions: [
            ...track.revisions,
            { revision, protocol: event.payload.protocol, rubric, date },
          ],
        });
        break;
      }

      case "track.archived": {
        const track = tracks.get(event.payload.trackId);

        if (track) tracks.set(track.id, { ...track, archived: true });
        else orphan();
        break;
      }

      case "goal.set": {
        if (!tracks.has(event.payload.trackId) || goals.has(event.payload.goalId)) {
          orphan();
          break;
        }

        // One active goal per track: a later goal for the same track replaces the earlier one.
        for (const goal of goals.values())
          if (goal.trackId === event.payload.trackId && goal.status.kind === "active")
            goals.set(goal.id, { ...goal, status: { kind: "retired", reason: "replaced", date } });

        goals.set(event.payload.goalId, {
          id: event.payload.goalId,
          trackId: event.payload.trackId,
          target: event.payload.target,
          targetDate: event.payload.targetDate ?? null,
          baselineResultId: event.payload.baselineResultId ?? null,
          setOn: date,
          setAt: event.id,
          status: { kind: "active" },
        });
        break;
      }

      case "goal.target-changed": {
        const goal = goals.get(event.payload.goalId);

        if (!goal) {
          orphan();
          break;
        }

        const { target, targetDate, baselineResultId } = event.payload;
        goals.set(goal.id, {
          ...goal,
          ...(target === undefined ? {} : { target }),
          ...(targetDate === undefined ? {} : { targetDate }),
          ...(baselineResultId === undefined ? {} : { baselineResultId }),
        });
        break;
      }

      case "goal.retired": {
        const goal = goals.get(event.payload.goalId);

        if (!goal) orphan();
        else if (goal.status.kind === "active")
          goals.set(goal.id, {
            ...goal,
            status: { kind: "retired", reason: event.payload.reason, date },
          });
        break;
      }

      case "goal.voided": {
        const goal = goals.get(event.payload.goalId);

        if (goal) goals.set(goal.id, { ...goal, status: { kind: "voided" } });
        else orphan();
        break;
      }

      case "exercise.defined":
        // Only the first definition creates an exercise; a repeat changes nothing.
        // Names change through renames, the rest through their own events.
        if (!exercises.has(event.payload.exerciseId))
          exercises.set(event.payload.exerciseId, {
            id: event.payload.exerciseId,
            name: event.payload.name,
            notes: event.payload.notes ?? null,
            archived: false,
            contributions: new Map(),
            equipment: event.payload.equipment,
            unit: event.payload.unit,
          });
        break;

      case "exercise.unit-set": {
        const exercise = exercises.get(event.payload.exerciseId);

        if (exercise) exercises.set(exercise.id, { ...exercise, unit: event.payload.unit });
        else orphan();
        break;
      }

      case "exercise.equipment-set": {
        const exercise = exercises.get(event.payload.exerciseId);

        if (exercise)
          exercises.set(exercise.id, { ...exercise, equipment: event.payload.equipment });
        else orphan();
        break;
      }

      case "equipment.added": {
        const { equipmentId, kind, name, loadKg } = event.payload;

        // Only the first add creates an item; a removed one stays removed.
        if (!equipment.has(equipmentId) && !removedEquipment.has(equipmentId))
          equipment.set(equipmentId, { id: equipmentId, kind, name, loadKg: loadKg ?? null });
        break;
      }

      case "equipment.changed": {
        const item = equipment.get(event.payload.equipmentId);

        if (item)
          equipment.set(item.id, {
            ...item,
            name: event.payload.name,
            loadKg: event.payload.loadKg ?? null,
          });
        else if (!removedEquipment.has(event.payload.equipmentId)) orphan();
        break;
      }

      case "equipment.removed":
        if (!equipment.delete(event.payload.equipmentId)) orphan();
        removedEquipment.add(event.payload.equipmentId);
        break;
      case "equipment.preset-defined":
      case "equipment.preset-changed": {
        const { presetId, name, equipmentIds } = event.payload;

        if (removedPresets.has(presetId)) break;

        if (event.type === "equipment.preset-changed" && !equipmentPresets.has(presetId)) {
          orphan();
          break;
        }

        // Like other definitions, only the first one creates the preset.
        if (event.type === "equipment.preset-defined" && equipmentPresets.has(presetId)) break;
        equipmentPresets.set(presetId, { id: presetId, name, equipmentIds });
        break;
      }

      case "equipment.preset-removed":
        if (!equipmentPresets.delete(event.payload.presetId)) orphan();
        removedPresets.add(event.payload.presetId);
        break;
      case "equipment.today-set":
        equipmentSelection = {
          date,
          equipmentIds: event.payload.equipmentIds,
          presetId: event.payload.presetId ?? null,
          floorOnly: event.payload.floorOnly ?? false,
        };
        break;

      case "exercise.renamed": {
        const exercise = exercises.get(event.payload.exerciseId);

        if (exercise) exercises.set(exercise.id, { ...exercise, name: event.payload.name });
        else orphan();
        break;
      }

      case "exercise.archived":
      case "exercise.restored": {
        const exercise = exercises.get(event.payload.exerciseId);

        if (exercise)
          exercises.set(exercise.id, {
            ...exercise,
            archived: event.type === "exercise.archived",
          });
        else orphan();
        break;
      }

      case "exercise.contribution-set":
      case "exercise.contribution-removed": {
        const exercise = exercises.get(event.payload.exerciseId);

        if (!exercise || !tracks.has(event.payload.trackId)) {
          orphan();
          break;
        }

        const contributions = new Map(exercise.contributions);

        if (event.type === "exercise.contribution-set")
          contributions.set(event.payload.trackId, event.payload.weight);
        else contributions.delete(event.payload.trackId);
        exercises.set(exercise.id, { ...exercise, contributions });
        break;
      }

      case "schedule.test-cadence-set":
        cadenceChanges.push({
          id: event.id,
          date,
          everyWeeks: event.payload.everyWeeks,
          anchorWeek: event.payload.anchorWeek,
        });
        break;
      case "mail.weekly-set":
        weeklyMail = event.payload.enabled;
        break;
      case "mail.last-week-requested":
        // Only the server's mail worker acts on it.
        break;
      case "test.day-started":
        if (testDays.has(event.payload.testDayId)) {
          orphan();
          break;
        }

        testDays.set(event.payload.testDayId, {
          id: event.payload.testDayId,
          date,
          startedAt: event.id,
          plannedTrackIds: event.payload.plannedTrackIds.filter((id) => tracks.has(id)),
          entries: new Map(),
          completed: false,
          discarded: false,
        });
        break;
      case "test.result-recorded": {
        const day = testDays.get(event.payload.testDayId);

        if (!day || !tracks.has(event.payload.trackId) || results.has(event.payload.resultId)) {
          orphan();
          break;
        }

        const version: ResultVersion = {
          at: event.id,
          value: event.payload.value,
          attempts: event.payload.attempts ?? null,
          rubricScores: event.payload.rubricScores ?? null,
          notes: event.payload.notes ?? null,
        };

        results.set(event.payload.resultId, {
          ...version,
          id: event.payload.resultId,
          trackId: event.payload.trackId,
          testDayId: day.id,
          protocolRevision: event.payload.protocolRevision,
          date: day.date,
          history: [version],
          voided: null,
        });
        day.entries.set(event.payload.trackId, {
          kind: "result",
          resultId: event.payload.resultId,
        });
        break;
      }

      case "test.goal-skipped": {
        const day = testDays.get(event.payload.testDayId);

        if (!day || !tracks.has(event.payload.trackId)) orphan();
        else
          day.entries.set(event.payload.trackId, { kind: "skipped", reason: event.payload.reason });
        break;
      }

      case "test.day-completed": {
        const day = testDays.get(event.payload.testDayId);

        if (day) day.completed = true;
        else orphan();
        break;
      }

      case "test.day-discarded": {
        // Like a void, a discard wins over a completion in any order.
        const day = testDays.get(event.payload.testDayId);

        if (day) day.discarded = true;
        else orphan();
        break;
      }

      case "test.result-corrected": {
        const result = results.get(event.payload.resultId);

        if (!result) {
          orphan();
          break;
        }

        const { value, attempts, rubricScores, notes } = event.payload;

        const version: ResultVersion = {
          at: event.id,
          value: value ?? result.value,
          attempts: attempts === undefined ? result.attempts : attempts,
          rubricScores: rubricScores ?? result.rubricScores,
          notes: notes === undefined ? result.notes : notes,
        };

        // A void always wins; the correction stays in the history only.
        results.set(result.id, {
          ...result,
          ...(result.voided ? {} : version),
          history: [...result.history, version],
        });
        break;
      }

      case "test.result-voided": {
        const result = results.get(event.payload.resultId);

        if (!result) {
          orphan();
          break;
        }

        results.set(result.id, { ...result, voided: { reason: event.payload.reason ?? null } });
        const day = testDays.get(result.testDayId);
        const entry = day?.entries.get(result.trackId);

        if (day && entry?.kind === "result" && entry.resultId === result.id)
          day.entries.delete(result.trackId);
        break;
      }

      case "training.session-started":
        if (sessions.has(event.payload.sessionId)) orphan();
        else
          sessions.set(event.payload.sessionId, {
            id: event.payload.sessionId,
            startedAt: event.occurredAt,
            timeKnown: !event.payload.timeUnknown,
            finishedAt: null,
            notes: null,
            focusTrackIds: event.payload.focusTrackIds ?? [],
            setIds: [],
          });
        break;
      case "training.session-focus-set": {
        const session = sessions.get(event.payload.sessionId);

        if (session)
          sessions.set(session.id, { ...session, focusTrackIds: event.payload.focusTrackIds });
        else orphan();
        break;
      }

      case "training.set-logged": {
        const session = sessions.get(event.payload.sessionId);

        if (!session || sets.has(event.payload.setId)) {
          orphan();
          break;
        }

        const { reps, seconds } = event.payload;
        sets.set(event.payload.setId, {
          id: event.payload.setId,
          sessionId: session.id,
          exerciseId: event.payload.exerciseId,
          amount:
            reps === undefined
              ? { kind: "seconds", seconds: seconds ?? 0 }
              : { kind: "reps", reps },
          loadKg: event.payload.loadKg ?? null,
          rpe: event.payload.rpe ?? null,
          note: event.payload.note ?? null,
          date: localDate(session.startedAt),
          loggedAt: event.occurredAt,
          edited: false,
          voided: false,
        });
        sessions.set(session.id, { ...session, setIds: [...session.setIds, event.payload.setId] });
        break;
      }

      case "training.session-finished": {
        const session = sessions.get(event.payload.sessionId);

        if (session)
          sessions.set(session.id, {
            ...session,
            finishedAt: event.occurredAt,
            notes: event.payload.notes ?? session.notes,
          });
        else orphan();
        break;
      }

      case "training.session-discarded":
        discardedSessions.add(event.payload.sessionId);
        break;

      case "training.set-corrected": {
        const set = sets.get(event.payload.setId);

        if (!set) {
          orphan();
          break;
        }

        if (set.voided) break;
        const { exerciseId, reps, seconds, loadKg, rpe, note } = event.payload;
        sets.set(set.id, {
          ...set,
          exerciseId: exerciseId ?? set.exerciseId,
          amount:
            reps !== undefined
              ? { kind: "reps", reps }
              : seconds !== undefined
                ? { kind: "seconds", seconds }
                : set.amount,
          loadKg: loadKg === undefined ? set.loadKg : loadKg,
          rpe: rpe === undefined ? set.rpe : rpe,
          note: note === undefined ? set.note : note,
          edited: true,
        });
        break;
      }

      case "training.set-voided": {
        const set = sets.get(event.payload.setId);

        if (set) sets.set(set.id, { ...set, voided: true });
        else orphan();
        break;
      }
    }
  }

  // A discard is final even when the start or an offline set sorts after it.
  for (const id of discardedSessions) {
    const session = sessions.get(id);

    if (!session) continue;

    for (const setId of session.setIds) sets.delete(setId);

    sessions.delete(id);
  }

  const presets = presetTrackOrder.filter((id) => tracks.has(id));
  // Removed items drop out of presets and the selection without further events.
  const existing = (ids: readonly string[]) => [...new Set(ids)].filter((id) => equipment.has(id));

  for (const preset of equipmentPresets.values())
    equipmentPresets.set(preset.id, { ...preset, equipmentIds: existing(preset.equipmentIds) });

  return {
    metrics,
    tracks,
    trackOrder: [...presets, ...definitionOrder.filter((id) => !presets.includes(id))],
    goals,
    exercises,
    equipment,
    equipmentPresets,
    equipmentSelection: equipmentSelection && {
      date: equipmentSelection.date,
      equipmentIds: existing(equipmentSelection.equipmentIds),
      presetId:
        equipmentSelection.presetId && equipmentPresets.has(equipmentSelection.presetId)
          ? equipmentSelection.presetId
          : null,
      floorOnly: equipmentSelection.floorOnly,
    },
    cadenceChanges,
    weeklyMail,
    testDays,
    results,
    sessions,
    sets,
    unknown,
    orphans,
  };
}
