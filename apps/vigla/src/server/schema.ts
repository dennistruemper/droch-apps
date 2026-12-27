import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";

/** Every user's private event log. Rows are immutable: a trigger aborts UPDATE. */
export const events = sqliteTable(
  "events",
  {
    serverSeq: integer("server_seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    actorId: text("actor_id").notNull(),
    type: text("type").notNull(),
    version: integer("version").notNull(),
    occurredAt: text("occurred_at").notNull(),
    payload: text("payload").notNull(),
    digest: text("digest").notNull(),
    receivedAt: integer("received_at").notNull(),
  },
  (table) => [
    index("events_actor_seq").on(table.actorId, table.serverSeq),
    // The mail worker looks up the few mail events every minute.
    index("events_type").on(table.type),
  ],
);

/**
 * One row naming this log. The migration creates it with a random ID; the server
 * creates a new one when the row is missing. A reset file, or a restored one whose
 * row was deleted, has a different ID, and devices push everything again.
 */
export const serverLog = sqliteTable("server_log", {
  key: integer("key").primaryKey(),
  logId: text("log_id").notNull(),
});

/** Delivery attempts of the weekly email, one row per user and occasion. */
export const weeklyMails = sqliteTable(
  "weekly_mails",
  {
    userId: text("user_id").notNull(),
    /** The Monday the email is due on, or the ID of the event that requested it. */
    occasion: text("occasion").notNull(),
    createdAt: integer("created_at").notNull(),
    attempts: integer("attempts").notNull(),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    finishedAt: integer("finished_at"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.occasion] })],
);
