import * as v from "valibot";
import { finiteNumberSchema, integerSchema, isoDateSchema } from "@repo/shared/validation";
import { envelopeSchema, type Envelope } from "./envelope.ts";
import { formatHlc, tick, type HlcState } from "./hlc.ts";

export const idSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(64),
  v.regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/u),
);

/**
 * Payload bounds, shared by the schemas below and by the client forms so a form
 * can never build an event its schema rejects.
 */
export const limits = {
  name: 80,
  shortName: 24,
  variant: 60,
  unit: 12,
  note: 1000,
  rubricCriteria: 10,
  criterion: 80,
  resultValue: 100000,
  reps: 10000,
  seconds: 86400,
  loadKg: 500,
  rpe: { min: 1, max: 10 },
  attempts: 10,
  reason: 200,
  plannedTracks: 40,
  equipmentItems: 100,
} as const;

/** Test weeks repeat every N ISO weeks. */
export const cadenceWeeks = { min: 4, max: 10, default: 4 } as const;

/** Trimmed text of 1 to `max` characters. */
const text = (max: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max));

const between = <Schema extends typeof finiteNumberSchema | typeof integerSchema>(
  schema: Schema,
  min: number,
  max: number,
) => v.pipe(schema, v.minValue(min), v.maxValue(max));

const name = text(limits.name);
const note = v.pipe(v.string(), v.maxLength(limits.note));
const dateSchema = isoDateSchema;

/** The Monday that starts an ISO week. */
const mondaySchema = v.pipe(
  dateSchema,
  v.check(
    (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1,
    "Expected the Monday of an ISO week",
  ),
);

const rubricSchema = v.pipe(
  v.array(text(limits.criterion)),
  v.minLength(1),
  v.maxLength(limits.rubricCriteria),
);

const rubricScores = v.pipe(v.array(v.picklist([0, 1, 2])), v.maxLength(limits.rubricCriteria));

const resultValue = between(finiteNumberSchema, 0, limits.resultValue);
const reps = between(integerSchema, 0, limits.reps);
const seconds = between(finiteNumberSchema, 0, limits.seconds);
const loadKg = between(finiteNumberSchema, -limits.loadKg, limits.loadKg);
const rpe = between(integerSchema, limits.rpe.min, limits.rpe.max);
const attempts = between(integerSchema, 1, limits.attempts);
const reason = text(limits.reason);

export const trackKinds = ["reps", "duration", "score"] as const;

/** What a set of an exercise records: repetitions or seconds. */
export const exerciseUnits = ["reps", "seconds"] as const;

export type ExerciseUnit = (typeof exerciseUnits)[number];

/**
 * Equipment an exercise can need. The floor is always available and never listed:
 * a requirement of `[]` means floor only.
 */
export const equipmentKinds = [
  "wall",
  "pull-up-bar",
  "low-bar",
  "rings-trx",
  "box-bench-chair",
  "kettlebell",
  "dumbbell",
  "band",
  "heel-wedge",
  "dip-bars",
  "towel",
  "door-frame",
] as const;

export type EquipmentKind = (typeof equipmentKinds)[number];

/** Kinds whose items may carry a weight, such as "Kettlebell 10 kg". */
export const weightedEquipmentKinds: readonly EquipmentKind[] = ["kettlebell", "dumbbell"];

/** All of the outer groups, one of the kinds in each group; `[]` is floor only. */
const equipmentRequirement = v.pipe(
  v.array(
    v.pipe(v.array(v.picklist(equipmentKinds)), v.minLength(1), v.maxLength(equipmentKinds.length)),
  ),
  v.maxLength(equipmentKinds.length),
);

const itemLoadKg = v.pipe(finiteNumberSchema, v.gtValue(0), v.maxValue(limits.loadKg));
const equipmentIds = v.pipe(v.array(idSchema), v.maxLength(limits.equipmentItems));
const trackIds = v.pipe(v.array(idSchema), v.maxLength(limits.plannedTracks));

/** Latest payload schema per event type. Types are never renamed or removed. */
export const payloadSchemas = {
  "metric.defined": v.strictObject({
    metricId: idSchema,
    name,
    shortName: v.optional(text(limits.shortName)),
  }),
  "metric.renamed": v.strictObject({ metricId: idSchema, name }),
  "metric.archived": v.strictObject({ metricId: idSchema }),
  "track.defined": v.strictObject({
    trackId: idSchema,
    metricId: idSchema,
    variant: text(limits.variant),
    kind: v.picklist(trackKinds),
    unit: text(limits.unit),
    direction: v.picklist(["higher", "lower"]),
    protocol: note,
    rubric: v.optional(rubricSchema),
  }),
  "track.protocol-revised": v.strictObject({
    trackId: idSchema,
    protocol: note,
    rubric: v.optional(rubricSchema),
  }),
  "track.archived": v.strictObject({ trackId: idSchema }),
  "goal.set": v.strictObject({
    goalId: idSchema,
    trackId: idSchema,
    target: resultValue,
    targetDate: v.optional(dateSchema),
    baselineResultId: v.optional(idSchema),
  }),
  "goal.target-changed": v.strictObject({
    goalId: idSchema,
    target: v.optional(resultValue),
    targetDate: v.optional(v.nullable(dateSchema)),
    baselineResultId: v.optional(v.nullable(idSchema)),
  }),
  "goal.retired": v.strictObject({
    goalId: idSchema,
    reason: v.picklist(["reached", "abandoned"]),
  }),
  "goal.voided": v.strictObject({ goalId: idSchema }),
  /** Version 2; version 1 had an optional unit, see `exerciseDefinedV1`. */
  "exercise.defined": v.strictObject({
    exerciseId: idSchema,
    name,
    notes: v.optional(note),
    equipment: equipmentRequirement,
    unit: v.picklist(exerciseUnits),
  }),
  "exercise.unit-set": v.strictObject({ exerciseId: idSchema, unit: v.picklist(exerciseUnits) }),
  "exercise.equipment-set": v.strictObject({
    exerciseId: idSchema,
    equipment: equipmentRequirement,
  }),
  "exercise.renamed": v.strictObject({ exerciseId: idSchema, name }),
  "exercise.archived": v.strictObject({ exerciseId: idSchema }),
  /** Brings an archived exercise back; the last archive or restore by HLC wins. */
  "exercise.restored": v.strictObject({ exerciseId: idSchema }),
  "exercise.contribution-set": v.strictObject({
    exerciseId: idSchema,
    trackId: idSchema,
    weight: v.picklist(["primary", "secondary"]),
  }),
  "exercise.contribution-removed": v.strictObject({ exerciseId: idSchema, trackId: idSchema }),
  "equipment.added": v.pipe(
    v.strictObject({
      equipmentId: idSchema,
      kind: v.picklist(equipmentKinds),
      name,
      loadKg: v.optional(itemLoadKg),
    }),
    v.check(
      (item) => item.loadKg === undefined || weightedEquipmentKinds.includes(item.kind),
      "Only kettlebells and dumbbells carry a weight",
    ),
  ),
  "equipment.changed": v.strictObject({
    equipmentId: idSchema,
    name,
    loadKg: v.optional(itemLoadKg),
  }),
  "equipment.removed": v.strictObject({ equipmentId: idSchema }),
  "equipment.preset-defined": v.strictObject({ presetId: idSchema, name, equipmentIds }),
  "equipment.preset-changed": v.strictObject({ presetId: idSchema, name, equipmentIds }),
  "equipment.preset-removed": v.strictObject({ presetId: idSchema }),
  "equipment.today-set": v.pipe(
    v.strictObject({
      equipmentIds,
      presetId: v.optional(idSchema),
      // Added before the first release: only exercises that need nothing but the floor.
      floorOnly: v.optional(v.literal(true)),
    }),
    v.check(
      (selection) => !selection.floorOnly || !selection.equipmentIds.length,
      "Floor only selects no equipment",
    ),
  ),
  "schedule.test-cadence-set": v.strictObject({
    everyWeeks: between(integerSchema, cadenceWeeks.min, cadenceWeeks.max),
    anchorWeek: mondaySchema,
  }),
  /** The weekly email, off until switched on. The unsubscribe link writes one on the server. */
  "mail.weekly-set": v.strictObject({ enabled: v.boolean() }),
  /** Asks the server to send last week's email now; it changes nothing in the projection. */
  "mail.last-week-requested": v.strictObject({}),
  "test.day-started": v.strictObject({
    testDayId: idSchema,
    plannedTrackIds: trackIds,
  }),
  "test.result-recorded": v.strictObject({
    resultId: idSchema,
    trackId: idSchema,
    testDayId: idSchema,
    value: resultValue,
    attempts: v.optional(attempts),
    protocolRevision: between(integerSchema, 1, 10000),
    rubricScores: v.optional(rubricScores),
    notes: v.optional(note),
  }),
  "test.goal-skipped": v.strictObject({
    testDayId: idSchema,
    trackId: idSchema,
    reason,
  }),
  "test.day-completed": v.strictObject({ testDayId: idSchema }),
  /** Abandons a test day that was not completed; it frees its week and counts for nothing. */
  "test.day-discarded": v.strictObject({ testDayId: idSchema }),
  "test.result-corrected": v.strictObject({
    resultId: idSchema,
    value: v.optional(resultValue),
    attempts: v.optional(v.nullable(attempts)),
    rubricScores: v.optional(rubricScores),
    notes: v.optional(v.nullable(note)),
  }),
  "test.result-voided": v.strictObject({
    resultId: idSchema,
    reason: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(limits.reason))),
  }),
  "training.session-started": v.strictObject({
    sessionId: idSchema,
    // Goals this session focuses on, to narrow the exercise picker; optional.
    focusTrackIds: v.optional(trackIds),
    // Added before the first release: a past session logged without a start time.
    timeUnknown: v.optional(v.literal(true)),
  }),
  "training.session-focus-set": v.strictObject({
    sessionId: idSchema,
    focusTrackIds: trackIds,
  }),
  "training.set-logged": v.pipe(
    v.strictObject({
      setId: idSchema,
      sessionId: idSchema,
      exerciseId: idSchema,
      reps: v.optional(reps),
      seconds: v.optional(seconds),
      loadKg: v.optional(loadKg),
      rpe: v.optional(rpe),
      note: v.optional(note),
    }),
    v.check(
      (set) => (set.reps === undefined) !== (set.seconds === undefined),
      "A set records either reps or seconds",
    ),
  ),
  "training.session-finished": v.strictObject({ sessionId: idSchema, notes: v.optional(note) }),
  "training.session-discarded": v.strictObject({ sessionId: idSchema }),
  "training.set-corrected": v.pipe(
    v.strictObject({
      setId: idSchema,
      exerciseId: v.optional(idSchema),
      reps: v.optional(reps),
      seconds: v.optional(seconds),
      loadKg: v.optional(v.nullable(loadKg)),
      rpe: v.optional(v.nullable(rpe)),
      note: v.optional(v.nullable(note)),
    }),
    v.check(
      (set) => set.reps === undefined || set.seconds === undefined,
      "A correction sets either reps or seconds",
    ),
  ),
  "training.set-voided": v.strictObject({ setId: idSchema }),
} as const;

export type EventType = keyof typeof payloadSchemas;

export type PayloadOf<Type extends EventType> = v.InferOutput<(typeof payloadSchemas)[Type]>;

/** A known event, upcast to the latest payload version of its type. */
export type DomainEvent = {
  [Type in EventType]: Envelope<Type, PayloadOf<Type>>;
}[EventType];

/** Older payload versions of a type and the pure function lifting each to the next. */
export type VersionHistory = {
  schemas: Record<number, v.GenericSchema>;
  upcasters: Record<number, (payload: unknown) => unknown>;
  latest: number;
};

export type Catalogue = {
  latest: Record<string, v.GenericSchema>;
  history: Record<string, VersionHistory>;
};

/**
 * `exercise.defined` version 1. Equipment and unit were added before the first
 * release: a definition without equipment needs only the floor, one without a unit
 * is lifted to version 2 by `exerciseDefinedV1ToV2`.
 */
const exerciseDefinedV1 = v.strictObject({
  exerciseId: idSchema,
  name,
  notes: v.optional(note),
  equipment: v.optional(equipmentRequirement, () => []),
  unit: v.optional(v.picklist(exerciseUnits)),
});

/**
 * Preset exercises that were timed when version 1 was current. Frozen here, so a
 * later change to the presets never changes what an old event means.
 */
const timedPresetsAtV1: ReadonlySet<string> = new Set([
  "preset:exercise-deep-squat-hold",
  "preset:exercise-assisted-deep-squat-hold",
  "preset:exercise-elevated-calf-stretch",
  "preset:exercise-frog-stretch",
  "preset:exercise-dead-hang",
  "preset:exercise-one-arm-assisted-hang",
  "preset:exercise-towel-hang",
  "preset:exercise-flexed-arm-hang",
  "preset:exercise-farmers-carry",
  "preset:exercise-push-up-plank-hold",
  "preset:exercise-plank",
  "preset:exercise-wall-sit",
  "preset:exercise-horse-stance-hold",
  "preset:exercise-isometric-split-squat-hold",
]);

/** A version 1 definition without a unit: timed presets count seconds, everything else reps. */
export function exerciseDefinedV1ToV2(payload: v.InferOutput<typeof exerciseDefinedV1>) {
  return {
    ...payload,
    unit: payload.unit ?? (timedPresetsAtV1.has(payload.exerciseId) ? "seconds" : "reps"),
  } satisfies PayloadOf<"exercise.defined">;
}

/**
 * Older payload versions per type. Stored events keep their version; `readPayload`
 * lifts them to the latest. Every version listed here has golden examples in
 * `fixtures/stored-events.ts`.
 */
export const catalogue: Catalogue = {
  latest: payloadSchemas,
  history: {
    "exercise.defined": {
      latest: 2,
      schemas: { 1: exerciseDefinedV1 },
      upcasters: { 1: (payload) => exerciseDefinedV1ToV2(v.parse(exerciseDefinedV1, payload)) },
    },
  },
};

export type PayloadCheck =
  | { ok: true; version: number; payload: unknown }
  | { ok: false; reason: "unknown-type" | "invalid" };

const isKnownType = (current: Catalogue, type: string) => Object.hasOwn(current.latest, type);

export function latestVersion(type: string, current: Catalogue = catalogue) {
  if (!isKnownType(current, type)) return null;

  return current.history[type]?.latest ?? 1;
}

/** Validate a stored or received payload and upcast it to the latest version. */
export function readPayload(
  type: string,
  version: number,
  payload: unknown,
  current: Catalogue = catalogue,
): PayloadCheck {
  const latest = latestVersion(type, current);

  if (latest === null || version > latest || version < 1)
    return { ok: false, reason: "unknown-type" };

  const history = current.history[type];
  let value = payload;

  for (let step = version; step < latest; step++) {
    const schema = history?.schemas[step];
    const upcaster = history?.upcasters[step];

    if (!schema || !upcaster) return { ok: false, reason: "unknown-type" };
    const parsed = v.safeParse(schema, value);

    if (!parsed.success) return { ok: false, reason: "invalid" };
    value = upcaster(parsed.output);
  }

  const parsed = v.safeParse(current.latest[type]!, value);

  return parsed.success
    ? { ok: true, version: latest, payload: parsed.output }
    : { ok: false, reason: "invalid" };
}

/** Turn a stored envelope into a typed domain event, or null when this build cannot read it. */
export function upcast(event: Envelope): DomainEvent | null {
  const checked = readPayload(event.type, event.version, event.payload);

  if (!checked.ok) return null;

  // SAFETY: readPayload validated the payload with the latest schema registered for this type.
  return { ...event, version: checked.version, payload: checked.payload } as DomainEvent;
}

/** An event to append before it receives its HLC identity. */
export type EventDraft = {
  [Type in EventType]: { type: Type; payload: PayloadOf<Type>; occurredAt?: string };
}[EventType];

/** A draft or event its schema rejects. The UI must never build one; this is a bug. */
export class InvalidEventError extends Error {
  constructor(
    readonly type: string,
    readonly issue: string,
  ) {
    super(`Refusing to store an invalid ${type} event (${issue}).`);
    this.name = "InvalidEventError";
  }
}

/** Throw unless every draft matches the latest payload schema of its type. */
export function assertValidDrafts(drafts: readonly EventDraft[]) {
  for (const draft of drafts) {
    const checked = readPayload(draft.type, latestVersion(draft.type) ?? 0, draft.payload);

    if (!checked.ok) throw new InvalidEventError(draft.type, `payload ${checked.reason}`);
  }
}

/**
 * Give drafts their immutable identity: one HLC tick per event, in draft order.
 * The caller persists the returned clock state together with the events. Invalid
 * drafts or envelopes throw, so nothing invalid can be stored or pushed.
 */
export function stampEvents(
  clock: { state: HlcState; deviceId: string; now: number; occurredAt: string },
  actorId: string,
  drafts: readonly EventDraft[],
): { state: HlcState; events: DomainEvent[] } {
  assertValidDrafts(drafts);
  let state = clock.state;

  const events = drafts.map((draft) => {
    state = tick(state, clock.now);

    // SAFETY: Each draft pairs a type with its own latest payload type, as EventDraft declares.
    const event = {
      id: formatHlc(state.wall, state.counter, clock.deviceId),
      type: draft.type,
      version: latestVersion(draft.type) ?? 1,
      actorId,
      occurredAt: draft.occurredAt ?? clock.occurredAt,
      payload: draft.payload,
    } as DomainEvent;

    const envelope = v.safeParse(envelopeSchema, event);

    if (!envelope.success) {
      const [issue] = envelope.issues;

      throw new InvalidEventError(draft.type, `envelope ${v.getDotPath(issue) ?? ""}`.trim());
    }

    return event;
  });

  return { state, events };
}
