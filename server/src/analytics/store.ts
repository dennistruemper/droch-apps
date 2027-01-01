import { and, desc, eq, gte, lt, min, ne, sql } from "drizzle-orm";
import { createHmac, randomBytes } from "node:crypto";
import type { connectDatabase } from "@repo/shared/database";
import { statisticsDays, type Statistics } from "@repo/nombroj/contracts";
import { counters, objections, salts, usage, visitors } from "./schema.ts";
import { dayOf, daysEndingWith, type Visit } from "./visit.ts";

type Database = ReturnType<typeof connectDatabase>["db"];

/** An app on the dashboard; `accountIds` is missing for apps without a server. */
export type TrackedApp = {
  id: string;
  title: string;
  /** Accounts with data in the app, or null when it has no sign-in. */
  accountIds?: () => string[] | null;
};

/** Entries per ranking on the dashboard. */
export const rankingSize = 10;

export function createStatisticsStore(
  db: Database,
  options: { now?: () => number; randomSalt?: () => string } = {},
) {
  const now = options.now ?? Date.now;
  const randomSalt = options.randomSalt ?? (() => randomBytes(32).toString("hex"));

  /** Today's salt. Older salts and visitor hashes are deleted when the day changes. */
  function saltFor(day: string) {
    const existing = db.select().from(salts).where(eq(salts.day, day)).get();

    if (existing) return existing.salt;

    db.delete(salts).where(ne(salts.day, day)).run();
    db.delete(visitors).where(ne(visitors.day, day)).run();
    const salt = randomSalt();
    db.insert(salts).values({ day, salt }).onConflictDoNothing().run();

    return db.select().from(salts).where(eq(salts.day, day)).get()!.salt;
  }

  function increment(day: string, app: string, kind: string, key: string) {
    db.insert(counters)
      .values({ day, app, kind, key, count: 1 })
      .onConflictDoUpdate({
        target: [counters.day, counters.app, counters.kind, counters.key],
        set: { count: sql`${counters.count} + 1` },
      })
      .run();
  }

  return {
    record(visit: Visit) {
      const day = dayOf(now());

      db.transaction(() => {
        const hash = createHmac("sha256", saltFor(day))
          .update(`${visit.app}\n${visit.identity}`)
          .digest("hex")
          .slice(0, 32);

        const first =
          db
            .insert(visitors)
            .values({ day, app: visit.app, hash })
            .onConflictDoNothing()
            .returning({ hash: visitors.hash })
            .all().length > 0;

        increment(day, visit.app, "views", "");
        increment(day, visit.app, "path", visit.path);

        if (visit.referrer) increment(day, visit.app, "referrer", visit.referrer);

        if (first) {
          increment(day, visit.app, "visitors", "");
          increment(day, visit.app, "device", visit.device);
        }
      });
    },

    /**
     * Leaves an account out of the account statistics, or counts it again. Objecting
     * deletes what was noted about it; past daily totals name no account and stay.
     */
    setObjection(userId: string, objects: boolean) {
      db.transaction(() => {
        if (objects) {
          db.insert(objections).values({ userId }).onConflictDoNothing().run();
          db.delete(usage).where(eq(usage.userId, userId)).run();
        } else db.delete(objections).where(eq(objections.userId, userId)).run();
      });
    },

    /** Notes that an account used an app today. Repeated calls change nothing. */
    recordUse(app: string, userId: string) {
      const day = dayOf(now());

      db.transaction(() => {
        if (db.select().from(objections).where(eq(objections.userId, userId)).get()) return;

        const newToday =
          db
            .insert(usage)
            .values({ app, userId, lastDay: day })
            .onConflictDoUpdate({
              target: [usage.app, usage.userId],
              set: { lastDay: day },
              setWhere: lt(usage.lastDay, day),
            })
            .returning({ userId: usage.userId })
            .all().length > 0;

        if (newToday) increment(day, app, "accounts", "");
      });
    },

    /** Totals only: no result identifies an account. */
    statistics(apps: readonly TrackedApp[], registered: number): Statistics {
      const days = daysEndingWith(dayOf(now()), statisticsDays);
      const first = days[0]!;

      const period = (app: string, kind: string) =>
        and(eq(counters.app, app), eq(counters.kind, kind), gte(counters.day, first));

      const ranking = (app: string, kind: string) =>
        db
          .select({ key: counters.key, views: sql<number>`sum(${counters.count})` })
          .from(counters)
          .where(period(app, kind))
          .groupBy(counters.key)
          .orderBy(desc(sql`sum(${counters.count})`), counters.key)
          .limit(rankingSize)
          .all();

      const objected = new Set(
        db
          .select()
          .from(objections)
          .all()
          .map((row) => row.userId),
      );

      const everUsed = db.select().from(usage).orderBy(usage.app).all();
      const uses = everUsed.filter((row) => row.lastDay >= first);

      const appsByAccount = new Map<string, string[]>();

      for (const { userId, app } of uses)
        appsByAccount.set(userId, [...(appsByAccount.get(userId) ?? []), app]);

      const combinations = new Map<string, { apps: string[]; accounts: number }>();

      for (const used of appsByAccount.values()) {
        const key = used.join("\n");
        const accounts = (combinations.get(key)?.accounts ?? 0) + 1;

        combinations.set(key, { apps: used, accounts });
      }

      return {
        accounts: { total: Math.max(0, registered - objected.size), active: appsByAccount.size },
        combinations: [...combinations.values()].toSorted((a, b) => b.accounts - a.accounts),
        apps: apps.map(({ id, title, accountIds }) => {
          const daily = new Map(
            days.map((day) => [day, { day, visitors: 0, views: 0, signedIn: 0 }]),
          );

          for (const row of db
            .select()
            .from(counters)
            .where(and(eq(counters.app, id), gte(counters.day, first), eq(counters.key, "")))
            .all()) {
            const entry = daily.get(row.day);

            if (entry && row.kind === "views") entry.views = row.count;

            if (entry && row.kind === "visitors") entry.visitors = row.count;

            if (entry && row.kind === "accounts") entry.signedIn = row.count;
          }

          const withData = accountIds?.() ?? null;

          // Accounts that only read have no data in the app, but they use it.
          const total =
            withData &&
            new Set([
              ...withData.filter((userId) => !objected.has(userId)),
              ...everUsed.filter((row) => row.app === id).map((row) => row.userId),
            ]).size;

          const since = db
            .select({ day: min(counters.day) })
            .from(counters)
            .where(eq(counters.app, id))
            .get()!.day;

          const devices = { mobile: 0, desktop: 0 };

          for (const row of ranking(id, "device"))
            if (row.key === "mobile" || row.key === "desktop") devices[row.key] = row.views;

          return {
            id,
            title,
            since,
            days: [...daily.values()],
            accounts:
              total === null
                ? null
                : { total, active: uses.filter((row) => row.app === id).length },
            paths: ranking(id, "path"),
            referrers: ranking(id, "referrer"),
            devices,
          };
        }),
      };
    },
  };
}

export type StatisticsStore = ReturnType<typeof createStatisticsStore>;
