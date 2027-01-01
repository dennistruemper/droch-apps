import type { connectDatabase } from "@repo/shared/database";
import { createStatisticsStore } from "./store.ts";
import { classify, dayOf, type PageLoad } from "./visit.ts";

export { createStatisticsStore, type TrackedApp } from "./store.ts";

export type { PageLoad };

type Database = ReturnType<typeof connectDatabase>["db"];

/**
 * Counts page loads the backend serves. Failures are logged and never affect the
 * response, and nothing is recorded while migrations are pending.
 */
export function createVisitRecorder(options: {
  db: Database;
  /** This site's origin; links within it are not referrers. */
  origin: string;
  ready: () => boolean;
  now?: () => number;
  log?: (message: string, details: Record<string, unknown>) => void;
}) {
  const store = createStatisticsStore(options.db, options.now ? { now: options.now } : {});
  const log = options.log ?? ((message, details) => console.error(message, details));

  return (load: PageLoad) => {
    try {
      const visit = classify(load, options.origin);

      if (visit && options.ready()) store.record(visit);
    } catch (error) {
      log("Visit not recorded", { error: error instanceof Error ? error.name : "unknown" });
    }
  };
}

/**
 * Notes which accounts use which app, at most once per day. Apps resolve the session
 * on every request, so a day already noted does not reach the database again.
 * Failures are logged and never affect the request.
 */
export function createUseRecorder(options: {
  db: Database;
  ready: () => boolean;
  now?: () => number;
  log?: (message: string, details: Record<string, unknown>) => void;
}) {
  const now = options.now ?? Date.now;
  const store = createStatisticsStore(options.db, { now });
  const log = options.log ?? ((message, details) => console.error(message, details));
  const noted = new Map<string, string>();

  return (app: string, userId: string) => {
    try {
      const key = `${app}\n${userId}`;
      const day = dayOf(now());

      if (noted.get(key) === day || !options.ready()) return;
      store.recordUse(app, userId);
      noted.set(key, day);
    } catch (error) {
      log("App use not recorded", { error: error instanceof Error ? error.name : "unknown" });
    }
  };
}
