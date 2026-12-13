import * as v from "valibot";
import { integerSchema } from "@repo/shared/validation";

export const appDefinition = {
  id: "poker",
  title: "Scrum poker",
  description: "Estimate together. No accounts needed.",
  themes: { light: "paper", dark: "ink" },
} as const;

export const deck = ["0", "0.5", "1", "2", "3", "5", "8", "13", "21", "?", "☕"] as const;
export const voteSchema = v.picklist(deck);
export const roomIdSchema = v.pipe(v.string(), v.regex(/^[a-f0-9]{24}$/u));
export const nameSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(32));

const roundSchema = v.pipe(integerSchema, v.gtValue(0));

export const createRoomSchema = v.object({
  name: nameSchema,
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
});

export const joinRoomSchema = v.object({ name: nameSchema });

export const voteCommandSchema = v.object({ round: roundSchema, vote: v.nullable(voteSchema) });

export const roundCommandSchema = v.object({ round: roundSchema });

export const roundAlertPreferencesSchema = v.object({
  desktopNotifications: v.boolean(),
  shuffleSound: v.boolean(),
});

export const roundAlertChangeSchema = v.strictObject({
  preference: v.picklist(["desktopNotifications", "shuffleSound"]),
  enabled: v.boolean(),
});

export type RoundAlertPreferences = v.InferOutput<typeof roundAlertPreferencesSchema>;

export type RoundAlertChange = v.InferOutput<typeof roundAlertChangeSchema>;

export const statusSchema = v.object({ app: v.literal("poker"), stage: v.literal("foundation") });

export const roomInfoSchema = v.object({
  id: roomIdSchema,
  title: v.string(),
  participantCount: integerSchema,
});

export const roomSnapshotSchema = v.object({
  id: roomIdSchema,
  title: v.string(),
  round: roundSchema,
  version: roundSchema,
  revealed: v.boolean(),
  participants: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      isCreator: v.boolean(),
      hasVoted: v.boolean(),
      vote: v.nullable(voteSchema),
    }),
  ),
  you: v.object({
    id: v.string(),
    isCreator: v.boolean(),
    vote: v.nullable(voteSchema),
    roundAlerts: roundAlertPreferencesSchema,
  }),
});

export type Vote = v.InferOutput<typeof voteSchema>;

export type RoomSnapshot = v.InferOutput<typeof roomSnapshotSchema>;

export type RoomInfo = v.InferOutput<typeof roomInfoSchema>;
