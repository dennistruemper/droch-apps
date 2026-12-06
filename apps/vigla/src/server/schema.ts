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
