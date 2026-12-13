import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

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
  (table) => [index("events_actor_seq").on(table.actorId, table.serverSeq)],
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
