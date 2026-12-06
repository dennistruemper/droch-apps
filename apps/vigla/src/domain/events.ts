import { z } from "zod";
import type { Envelope } from "./envelope.ts";
import { formatHlc, tick, type HlcState } from "./hlc.ts";

export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/);

const name = z.string().trim().min(1).max(80);
const note = z.string().max(1000);
const dateSchema = z.iso.date();
const rubricSchema = z.array(z.string().trim().min(1).max(80)).min(1).max(10);
const rubricScores = z.array(z.union([z.literal(0), z.literal(1), z.literal(2)])).max(10);
const resultValue = z.number().finite().min(0).max(100000);
const reps = z.number().int().min(0).max(10000);
const seconds = z.number().finite().min(0).max(86400);
const loadKg = z.number().finite().min(-500).max(500);
const rpe = z.number().int().min(1).max(10);

export const trackKinds = ["reps", "duration", "score"] as const;

/** Latest payload schema per event type. Types are never renamed or removed. */
export const payloadSchemas = {
  "metric.defined": z.strictObject({
    metricId: idSchema,
    name,
    shortName: z.string().trim().min(1).max(24).optional(),
  }),
  "metric.renamed": z.strictObject({ metricId: idSchema, name }),
  "metric.archived": z.strictObject({ metricId: idSchema }),
  "track.defined": z.strictObject({
    trackId: idSchema,
    metricId: idSchema,
    variant: z.string().trim().min(1).max(60),
    kind: z.enum(trackKinds),
    unit: z.string().trim().min(1).max(12),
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
  "exercise.defined": z.strictObject({ exerciseId: idSchema, name, notes: note.optional() }),
  "exercise.renamed": z.strictObject({ exerciseId: idSchema, name }),
  "exercise.archived": z.strictObject({ exerciseId: idSchema }),
  "exercise.contribution-set": z.strictObject({
    exerciseId: idSchema,
    trackId: idSchema,
    weight: z.enum(["primary", "secondary"]),
  }),
  "exercise.contribution-removed": z.strictObject({ exerciseId: idSchema, trackId: idSchema }),
  "schedule.test-cadence-set": z.strictObject({
    everyDays: z.number().int().min(7).max(91),
    anchorDate: dateSchema,
  }),
  "test.day-started": z.strictObject({
    testDayId: idSchema,
    plannedTrackIds: z.array(idSchema).max(40),
  }),
  "test.result-recorded": z.strictObject({
    resultId: idSchema,
    trackId: idSchema,
    testDayId: idSchema,
    value: resultValue,
    attempts: z.number().int().min(1).max(10).optional(),
    protocolRevision: z.number().int().min(1).max(10000),
    rubricScores: rubricScores.optional(),
    notes: note.optional(),
  }),
  "test.goal-skipped": z.strictObject({
    testDayId: idSchema,
    trackId: idSchema,
    reason: z.string().trim().min(1).max(200),
  }),
  "test.day-completed": z.strictObject({ testDayId: idSchema }),
  "test.result-corrected": z.strictObject({
    resultId: idSchema,
    value: resultValue.optional(),
    attempts: z.number().int().min(1).max(10).nullable().optional(),
    rubricScores: rubricScores.optional(),
    notes: note.nullable().optional(),
  }),
  "test.result-voided": z.strictObject({
    resultId: idSchema,
    reason: z.string().trim().max(200).optional(),
  }),
  "training.session-started": z.strictObject({ sessionId: idSchema }),
  "training.set-logged": z
    .strictObject({
      setId: idSchema,
      sessionId: idSchema,
      exerciseId: idSchema,
      reps: reps.optional(),
      seconds: seconds.optional(),
      loadKg: loadKg.optional(),
      rpe: rpe.optional(),
      note: z.string().max(1000).optional(),
    })
    .refine((set) => (set.reps === undefined) !== (set.seconds === undefined), {
      message: "A set records either reps or seconds",
    }),
  "training.session-finished": z.strictObject({ sessionId: idSchema, notes: note.optional() }),
  "training.set-corrected": z
    .strictObject({
      setId: idSchema,
      exerciseId: idSchema.optional(),
      reps: reps.optional(),
      seconds: seconds.optional(),
      loadKg: loadKg.nullable().optional(),
      rpe: rpe.nullable().optional(),
      note: z.string().max(1000).nullable().optional(),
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

/** No type has an older version yet; add entries here when a payload's meaning changes. */
export const catalogue: Catalogue = { latest: payloadSchemas, history: {} };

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

/**
 * Give drafts their immutable identity: one HLC tick per event, in draft order.
 * The caller persists the returned clock state together with the events.
 */
export function stampEvents(
  clock: { state: HlcState; deviceId: string; now: number; occurredAt: string },
  actorId: string,
  drafts: readonly EventDraft[],
): { state: HlcState; events: DomainEvent[] } {
  let state = clock.state;

  const events = drafts.map((draft) => {
    state = tick(state, clock.now);

    // SAFETY: Each draft pairs a type with its own latest payload type, as EventDraft declares.
    return {
      id: formatHlc(state.wall, state.counter, clock.deviceId),
      type: draft.type,
      version: latestVersion(draft.type) ?? 1,
      actorId,
      occurredAt: draft.occurredAt ?? clock.occurredAt,
      payload: draft.payload,
    } as DomainEvent;
  });

  return { state, events };
}
