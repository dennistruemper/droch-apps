import { z } from "zod";
import { envelopeSchema, type Envelope } from "./envelope.ts";
import { formatHlc, tick, type HlcState } from "./hlc.ts";

export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/);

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

const name = z.string().trim().min(1).max(limits.name);
const note = z.string().max(limits.note);
const dateSchema = z.iso.date();

/** The Monday that starts an ISO week. */
const mondaySchema = dateSchema.refine(
  (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1,
  "Expected the Monday of an ISO week",
);

const rubricSchema = z
  .array(z.string().trim().min(1).max(limits.criterion))
  .min(1)
  .max(limits.rubricCriteria);

const rubricScores = z
  .array(z.union([z.literal(0), z.literal(1), z.literal(2)]))
  .max(limits.rubricCriteria);

const resultValue = z.number().finite().min(0).max(limits.resultValue);
const reps = z.number().int().min(0).max(limits.reps);
const seconds = z.number().finite().min(0).max(limits.seconds);
const loadKg = z.number().finite().min(-limits.loadKg).max(limits.loadKg);
const rpe = z.number().int().min(limits.rpe.min).max(limits.rpe.max);
const attempts = z.number().int().min(1).max(limits.attempts);
const reason = z.string().trim().min(1).max(limits.reason);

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
const equipmentRequirement = z
  .array(z.array(z.enum(equipmentKinds)).min(1).max(equipmentKinds.length))
  .max(equipmentKinds.length);

const itemLoadKg = z.number().finite().positive().max(limits.loadKg);
const equipmentIds = z.array(idSchema).max(limits.equipmentItems);

/** Latest payload schema per event type. Types are never renamed or removed. */
export const payloadSchemas = {
  "metric.defined": z.strictObject({
    metricId: idSchema,
    name,
    shortName: z.string().trim().min(1).max(limits.shortName).optional(),
  }),
  "metric.renamed": z.strictObject({ metricId: idSchema, name }),
  "metric.archived": z.strictObject({ metricId: idSchema }),
  "track.defined": z.strictObject({
    trackId: idSchema,
    metricId: idSchema,
    variant: z.string().trim().min(1).max(limits.variant),
    kind: z.enum(trackKinds),
    unit: z.string().trim().min(1).max(limits.unit),
    direction: z.enum(["higher", "lower"]),
    protocol: note,
    rubric: rubricSchema.optional(),
  }),
  "track.protocol-revised": z.strictObject({
    trackId: idSchema,
    protocol: note,
    rubric: rubricSchema.optional(),
  }),
  "track.archived": z.strictObject({ trackId: idSchema }),
  "goal.set": z.strictObject({
    goalId: idSchema,
    trackId: idSchema,
    target: resultValue,
    targetDate: dateSchema.optional(),
    baselineResultId: idSchema.optional(),
  }),
  "goal.target-changed": z.strictObject({
    goalId: idSchema,
    target: resultValue.optional(),
    targetDate: dateSchema.nullable().optional(),
    baselineResultId: idSchema.nullable().optional(),
  }),
  "goal.retired": z.strictObject({ goalId: idSchema, reason: z.enum(["reached", "abandoned"]) }),
  "goal.voided": z.strictObject({ goalId: idSchema }),
  /** Version 2; version 1 had an optional unit, see `exerciseDefinedV1`. */
  "exercise.defined": z.strictObject({
    exerciseId: idSchema,
    name,
    notes: note.optional(),
    equipment: equipmentRequirement,
    unit: z.enum(exerciseUnits),
  }),
  "exercise.unit-set": z.strictObject({ exerciseId: idSchema, unit: z.enum(exerciseUnits) }),
  "exercise.equipment-set": z.strictObject({
    exerciseId: idSchema,
    equipment: equipmentRequirement,
  }),
  "exercise.renamed": z.strictObject({ exerciseId: idSchema, name }),
  "exercise.archived": z.strictObject({ exerciseId: idSchema }),
  /** Brings an archived exercise back; the last archive or restore by HLC wins. */
  "exercise.restored": z.strictObject({ exerciseId: idSchema }),
  "exercise.contribution-set": z.strictObject({
    exerciseId: idSchema,
    trackId: idSchema,
    weight: z.enum(["primary", "secondary"]),
  }),
  "exercise.contribution-removed": z.strictObject({ exerciseId: idSchema, trackId: idSchema }),
  "equipment.added": z
    .strictObject({
      equipmentId: idSchema,
      kind: z.enum(equipmentKinds),
      name,
      loadKg: itemLoadKg.optional(),
    })
    .refine((item) => item.loadKg === undefined || weightedEquipmentKinds.includes(item.kind), {
      message: "Only kettlebells and dumbbells carry a weight",
    }),
  "equipment.changed": z.strictObject({
    equipmentId: idSchema,
    name,
    loadKg: itemLoadKg.optional(),
  }),
  "equipment.removed": z.strictObject({ equipmentId: idSchema }),
  "equipment.preset-defined": z.strictObject({ presetId: idSchema, name, equipmentIds }),
  "equipment.preset-changed": z.strictObject({ presetId: idSchema, name, equipmentIds }),
  "equipment.preset-removed": z.strictObject({ presetId: idSchema }),
  "equipment.today-set": z
    .strictObject({
      equipmentIds,
      presetId: idSchema.optional(),
      // Added before the first release: only exercises that need nothing but the floor.
      floorOnly: z.literal(true).optional(),
    })
    .refine((selection) => !selection.floorOnly || !selection.equipmentIds.length, {
      message: "Floor only selects no equipment",
    }),
  "schedule.test-cadence-set": z.strictObject({
    everyWeeks: z.number().int().min(cadenceWeeks.min).max(cadenceWeeks.max),
    anchorWeek: mondaySchema,
  }),
  "test.day-started": z.strictObject({
    testDayId: idSchema,
    plannedTrackIds: z.array(idSchema).max(limits.plannedTracks),
  }),
  "test.result-recorded": z.strictObject({
    resultId: idSchema,
    trackId: idSchema,
    testDayId: idSchema,
    value: resultValue,
    attempts: attempts.optional(),
    protocolRevision: z.number().int().min(1).max(10000),
    rubricScores: rubricScores.optional(),
    notes: note.optional(),
  }),
  "test.goal-skipped": z.strictObject({
    testDayId: idSchema,
    trackId: idSchema,
    reason,
  }),
  "test.day-completed": z.strictObject({ testDayId: idSchema }),
  /** Abandons a test day that was not completed; it frees its week and counts for nothing. */
  "test.day-discarded": z.strictObject({ testDayId: idSchema }),
  "test.result-corrected": z.strictObject({
    resultId: idSchema,
    value: resultValue.optional(),
    attempts: attempts.nullable().optional(),
    rubricScores: rubricScores.optional(),
    notes: note.nullable().optional(),
  }),
  "test.result-voided": z.strictObject({
    resultId: idSchema,
    reason: z.string().trim().max(limits.reason).optional(),
  }),
  "training.session-started": z.strictObject({
    sessionId: idSchema,
    // Goals this session focuses on, to narrow the exercise picker; optional.
    focusTrackIds: z.array(idSchema).max(limits.plannedTracks).optional(),
    // Added before the first release: a past session logged without a start time.
    timeUnknown: z.literal(true).optional(),
  }),
  "training.session-focus-set": z.strictObject({
    sessionId: idSchema,
    focusTrackIds: z.array(idSchema).max(limits.plannedTracks),
  }),
  "training.set-logged": z
    .strictObject({
      setId: idSchema,
      sessionId: idSchema,
      exerciseId: idSchema,
      reps: reps.optional(),
      seconds: seconds.optional(),
      loadKg: loadKg.optional(),
      rpe: rpe.optional(),
      note: note.optional(),
    })
    .refine((set) => (set.reps === undefined) !== (set.seconds === undefined), {
      message: "A set records either reps or seconds",
    }),
  "training.session-finished": z.strictObject({ sessionId: idSchema, notes: note.optional() }),
  "training.session-discarded": z.strictObject({ sessionId: idSchema }),
  "training.set-corrected": z
    .strictObject({
      setId: idSchema,
      exerciseId: idSchema.optional(),
      reps: reps.optional(),
      seconds: seconds.optional(),
      loadKg: loadKg.nullable().optional(),
      rpe: rpe.nullable().optional(),
      note: note.nullable().optional(),
    })
    .refine((set) => set.reps === undefined || set.seconds === undefined, {
      message: "A correction sets either reps or seconds",
    }),
  "training.set-voided": z.strictObject({ setId: idSchema }),
} as const;

export type EventType = keyof typeof payloadSchemas;

export type PayloadOf<Type extends EventType> = z.infer<(typeof payloadSchemas)[Type]>;

/** A known event, upcast to the latest payload version of its type. */
export type DomainEvent = {
  [Type in EventType]: Envelope<Type, PayloadOf<Type>>;
}[EventType];

/** Older payload versions of a type and the pure function lifting each to the next. */
export type VersionHistory = {
  schemas: Record<number, z.ZodType>;
  upcasters: Record<number, (payload: unknown) => unknown>;
  latest: number;
};

export type Catalogue = {
  latest: Record<string, z.ZodType>;
  history: Record<string, VersionHistory>;
};

/**
 * `exercise.defined` version 1. Equipment and unit were added before the first
 * release: a definition without equipment needs only the floor, one without a unit
 * is lifted to version 2 by `exerciseDefinedV1ToV2`.
 */
const exerciseDefinedV1 = z.strictObject({
  exerciseId: idSchema,
  name,
  notes: note.optional(),
  equipment: equipmentRequirement.default([]),
  unit: z.enum(exerciseUnits).optional(),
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
export function exerciseDefinedV1ToV2(payload: z.infer<typeof exerciseDefinedV1>) {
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
      upcasters: { 1: (payload) => exerciseDefinedV1ToV2(exerciseDefinedV1.parse(payload)) },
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
    const parsed = schema.safeParse(value);

    if (!parsed.success) return { ok: false, reason: "invalid" };
    value = upcaster(parsed.data);
  }

  const parsed = current.latest[type]!.safeParse(value);

  return parsed.success
    ? { ok: true, version: latest, payload: parsed.data }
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

    const envelope = envelopeSchema.safeParse(event);

    if (!envelope.success)
      throw new InvalidEventError(
        draft.type,
        `envelope ${envelope.error.issues[0]?.path.join(".") ?? ""}`.trim(),
      );

    return event;
  });

  return { state, events };
}
