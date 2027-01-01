import * as v from "valibot";
import { emailSchema } from "@repo/shared/contracts/auth";
import { isoDateSchema } from "@repo/shared/validation";

export const appDefinition = {
  id: "nombroj",
  title: "Nombroj",
  description: "Visitor statistics for the apps.",
  themes: { light: "paper", dark: "ink" },
  /** Not counted itself; the app list shows it only to accounts that may open it. */
  unlisted: true,
} as const;

/** Days the dashboard shows, today included. */
export const statisticsDays = 30;

const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** `total` has data in the app or used it at any time; `active` used it within the period. */
const accounts = v.object({ total: count, active: count });

const ranking = v.array(v.object({ key: v.string(), views: count }));

export const appStatisticsSchema = v.object({
  id: v.string(),
  title: v.string(),
  /** The first counted day, so averages leave out the time before it. */
  since: v.nullable(isoDateSchema),
  /**
   * Oldest first; one entry per day of the period, including days without visits.
   * `signedIn` counts the accounts that used the app that day.
   */
  days: v.array(v.object({ day: isoDateSchema, visitors: count, views: count, signedIn: count })),
  /** Null for apps without sign-in. */
  accounts: v.nullable(accounts),
  paths: ranking,
  referrers: ranking,
  devices: v.object({ mobile: count, desktop: count }),
});

export const statisticsSchema = v.object({
  apps: v.array(appStatisticsSchema),
  /** Every registered account once, whichever apps it uses. */
  accounts,
  /** Accounts active within the period, by the exact set of apps they used. */
  combinations: v.array(v.object({ apps: v.array(v.string()), accounts: count })),
});

/** Whether the account with this address objects to the account statistics. */
export const objectionSchema = v.object({ email: emailSchema, objects: v.boolean() });

export type AppStatistics = v.InferOutput<typeof appStatisticsSchema>;

export type Statistics = v.InferOutput<typeof statisticsSchema>;
