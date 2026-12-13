import * as v from "valibot";
import { finiteNumberSchema, integerSchema, uuidSchema } from "@repo/shared/validation";
import { envelopeSchema, hlcSchema } from "../domain/index.ts";

export const appDefinition = {
  id: "vigla",
  title: "Vigla",
  description: "Track movement and strength goals with regular test days. Works offline.",
  themes: { light: "paper", dark: "ink" },
  /** Bundled after the Vite build into /vigla/sw.js with the precache list. */
  serviceWorker: "src/client/sw.ts",
} as const;

export const statusSchema = v.object({ app: v.literal("vigla"), stage: v.literal("ready") });

export const syncLimits = {
  bodyBytes: 512 * 1024,
  pushEvents: 200,
  pullEvents: 500,
  eventBytes: 8 * 1024,
  /** Stored events per user; about 15 years at the expected 10–15k a year. */
  eventsPerUser: 200_000,
  /** Sync requests per user and minute; a first sync of a large log pages well below it. */
  requestsPerMinute: 300,
} as const;

export const rejectionReasons = [
  "invalid",
  "unknown-type",
  "actor-mismatch",
  "id-conflict",
  "too-large",
  "clock-ahead",
  "quota",
] as const;

export type RejectionReason = (typeof rejectionReasons)[number];

/**
 * Rejections a retry cannot fix. The others stay pending and are pushed again:
 * `unknown-type` means the server runs an older build, `actor-mismatch` another
 * account, `clock-ahead` an HLC more than a day ahead of server time (written with a
 * wrong clock; accepted once that time is reached) and `quota` a full server log.
 */
export const finalRejections = ["invalid", "too-large", "id-conflict"] as const;

export type FinalRejection = (typeof finalRejections)[number];

export function isFinalRejection(reason: RejectionReason | undefined): reason is FinalRejection {
  return finalRejections.some((final) => final === reason);
}

/** Envelope fields are checked per event on the server so one bad event cannot fail a push. */
const sequence = (min: number) => v.pipe(integerSchema, v.minValue(min));

export const syncRequestSchema = v.strictObject({
  /** The user whose device log this is; a different session user gets 409. */
  expectedUserId: uuidSchema,
  cursor: sequence(0),
  push: v.pipe(v.array(v.unknown()), v.maxLength(syncLimits.pushEvents)),
  build: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  recoverConflicts: v.optional(v.literal(true)),
  /**
   * The ID of the device's event at `cursor`. When the server has another event or
   * none there, its file was restored from an older copy: it answers `resetCursor`.
   */
  cursorId: v.optional(hlcSchema),
});

export type SyncRequest = v.InferOutput<typeof syncRequestSchema>;

export const storedEventSchema = v.strictObject({ event: envelopeSchema, serverSeq: sequence(1) });

export type StoredEvent = v.InferOutput<typeof storedEventSchema>;

export const syncResponseSchema = v.strictObject({
  /** Identity of the server's log; a new value means it was reset or restored. */
  logId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  acknowledged: v.array(v.strictObject({ id: v.string(), serverSeq: sequence(1) })),
  rejected: v.array(v.strictObject({ id: v.string(), reason: v.picklist(rejectionReasons) })),
  events: v.array(storedEventSchema),
  /** Accepted events requested for ID conflicts, independent of the pull cursor. */
  conflicts: v.optional(v.pipe(v.array(storedEventSchema), v.maxLength(syncLimits.pushEvents))),
  cursor: sequence(0),
  hasMore: v.boolean(),
  serverTime: finiteNumberSchema,
  /**
   * The server lacks the event at the request's cursor (restored from an older copy).
   * Nothing was pushed or pulled; the device forgets its acknowledgements and cursor
   * and pushes and pulls everything again, as for a new `logId`.
   */
  resetCursor: v.optional(v.literal(true)),
});

export type SyncResponse = v.InferOutput<typeof syncResponseSchema>;
