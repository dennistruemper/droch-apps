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

/** Envelope fields are checked per event on the server so one bad event cannot fail a push. */
export const syncRequestSchema = z.strictObject({
  cursor: z.number().int().min(0),
  push: z.array(z.unknown()).max(syncLimits.pushEvents),
  build: z.string().min(1).max(64),
});

export type SyncRequest = z.infer<typeof syncRequestSchema>;

export const storedEventSchema = z.strictObject({
  event: envelopeSchema,
  serverSeq: z.number().int().min(1),
});

export type StoredEvent = z.infer<typeof storedEventSchema>;

export const syncResponseSchema = z.strictObject({
  acknowledged: z.array(z.strictObject({ id: z.string(), serverSeq: z.number().int().min(1) })),
  rejected: z.array(z.strictObject({ id: z.string(), reason: z.enum(rejectionReasons) })),
  events: z.array(storedEventSchema),
  cursor: z.number().int().min(0),
  hasMore: z.boolean(),
  serverTime: z.number(),
});

export type SyncResponse = z.infer<typeof syncResponseSchema>;
