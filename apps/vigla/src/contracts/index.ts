import { z } from "zod";
import { envelopeSchema } from "../domain/index.ts";

export const appDefinition = {
  id: "vigla",
  title: "Vigla",
  description: "Track movement and strength goals with regular test days. Works offline.",
  themes: { light: "paper", dark: "ink" },
  /** Bundled after the Vite build into /vigla/sw.js with the precache list. */
  serviceWorker: "src/client/sw.ts",
} as const;

export const statusSchema = z.object({ app: z.literal("vigla"), stage: z.literal("ready") });

export const syncLimits = {
  bodyBytes: 512 * 1024,
  pushEvents: 200,
  pullEvents: 500,
  eventBytes: 8 * 1024,
} as const;

export const rejectionReasons = [
  "invalid",
  "unknown-type",
  "actor-mismatch",
  "id-conflict",
  "too-large",
] as const;

export type RejectionReason = (typeof rejectionReasons)[number];

/**
 * Rejections a retry cannot fix. The others stay pending and are pushed again:
 * `unknown-type` means the server runs an older build, `actor-mismatch` another account.
 */
export const finalRejections = ["invalid", "too-large", "id-conflict"] as const;

export type FinalRejection = (typeof finalRejections)[number];

export function isFinalRejection(reason: RejectionReason | undefined): reason is FinalRejection {
  return finalRejections.some((final) => final === reason);
}

/** Envelope fields are checked per event on the server so one bad event cannot fail a push. */
export const syncRequestSchema = z.strictObject({
  /** The user whose device log this is; a different session user gets 409. */
  expectedUserId: z.uuid(),
  cursor: z.number().int().min(0),
  push: z.array(z.unknown()).max(syncLimits.pushEvents),
  build: z.string().min(1).max(64),
  recoverConflicts: z.literal(true).optional(),
});

export type SyncRequest = z.infer<typeof syncRequestSchema>;

export const storedEventSchema = z.strictObject({
  event: envelopeSchema,
  serverSeq: z.number().int().min(1),
});

export type StoredEvent = z.infer<typeof storedEventSchema>;

export const syncResponseSchema = z.strictObject({
  /** Identity of the server's log; a new value means it was reset or restored. */
  logId: z.string().min(1).max(64),
  acknowledged: z.array(z.strictObject({ id: z.string(), serverSeq: z.number().int().min(1) })),
  rejected: z.array(z.strictObject({ id: z.string(), reason: z.enum(rejectionReasons) })),
  events: z.array(storedEventSchema),
  /** Accepted events requested for ID conflicts, independent of the pull cursor. */
  conflicts: z.array(storedEventSchema).max(syncLimits.pushEvents).optional(),
  cursor: z.number().int().min(0),
  hasMore: z.boolean(),
  serverTime: z.number(),
});

export type SyncResponse = z.infer<typeof syncResponseSchema>;
