import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** One random salt per day. Deleting it makes that day's visitor hashes unlinkable. */
export const salts = sqliteTable("salts", {
  day: text("day").primaryKey(),
  salt: text("salt").notNull(),
});

/** Today's visitor hashes, only to count each visitor once. Deleted after the day. */
export const visitors = sqliteTable(
  "visitors",
  {
    day: text("day").notNull(),
    app: text("app").notNull(),
    hash: text("hash").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.app, table.hash] })],
);

/**
 * Daily counters without personal data. `kind` is `views`, `visitors`, `accounts`,
 * `path`, `referrer` or `device`; `key` is empty for the totals.
 */
export const counters = sqliteTable(
  "counters",
  {
    day: text("day").notNull(),
    app: text("app").notNull(),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.app, table.kind, table.key] })],
);

/** Accounts that objected to the account statistics; nothing else is kept about them. */
export const objections = sqliteTable("objections", {
  userId: text("user_id").primaryKey(),
});

/** The last day each account used an app. */
export const usage = sqliteTable(
  "usage",
  {
    app: text("app").notNull(),
    userId: text("user_id").notNull(),
    lastDay: text("last_day").notNull(),
  },
  (table) => [primaryKey({ columns: [table.app, table.userId] })],
);
