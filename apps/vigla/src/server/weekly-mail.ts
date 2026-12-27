import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNull, like, lt } from "drizzle-orm";
import type { connectDatabase } from "@repo/shared/database";
import type { SendMail } from "@repo/shared/mail";
import {
  parseHlc,
  project,
  serverDevicePrefix,
  stampEvents,
  weeklyReport,
  weekStart,
} from "../domain/index.ts";
import { berlinDate, berlinIso, instantAt } from "./berlin-time.ts";
import { weeklyMails } from "./schema.ts";
import type { EventStore } from "./store.ts";
import { weeklyMailContent } from "./weekly-mail-content.ts";

type Database = ReturnType<typeof connectDatabase>["db"];

const minute = 60_000;
const hour = 60 * minute;

/** Monday, Berlin time. */
const sendHour = 8;

/** After a longer outage "last week" would mislead, so that week's mail is dropped. */
const sendWindow = 48 * hour;

const maxAttempts = 8;

/** Requested emails per user and day; further requests are ignored. */
const requestsPerDay = 10;

/** Rows are kept well beyond the time in which their occasion could still be sent. */
const keepRows = 14 * 24 * hour;

/** The wait before attempt `attempts + 1`; it also outlasts a send still in progress. */
const retryDelay = (attempts: number) => Math.min(5 * minute * 2 ** (attempts - 1), 4 * hour);

export const unsubscribePath = "/weekly-email/unsubscribe";

/** Signed links that switch off one user's weekly email without signing in. */
export function createUnsubscribeLinks(secret: string, origin: string) {
  const sign = (userId: string) =>
    createHmac("sha256", secret).update(`vigla-weekly-email\0${userId}`).digest("hex");

  return {
    link(userId: string) {
      const url = new URL(`/api/vigla${unsubscribePath}`, origin);

      url.searchParams.set("user", userId);
      url.searchParams.set("token", sign(userId));

      return url.href;
    },
    verify(userId: string, token: string) {
      return (
        /^[a-f0-9]{64}$/.test(token) &&
        timingSafeEqual(Buffer.from(token, "hex"), Buffer.from(sign(userId), "hex"))
      );
    },
  };
}

/** Switch the email off with a server-written event, which syncs to the user's devices. */
export function unsubscribe(store: EventStore, userId: string, now: number) {
  if (!store.weeklyMailSettings().some((entry) => entry.userId === userId && entry.enabled)) return;

  // Sort after everything the user's devices wrote, also when their clock runs ahead.
  const last = parseHlc(store.lastEventId(userId) ?? "");

  const { events } = stampEvents(
    {
      state: last ? { wall: last.wall, counter: last.counter } : { wall: 0, counter: 0 },
      deviceId: `${serverDevicePrefix}${randomBytes(10).toString("hex")}`,
      now,
      occurredAt: berlinIso(now),
    },
    userId,
    [{ type: "mail.weekly-set", payload: { enabled: false } }],
  );

  // A full log must not keep the mail coming.
  const { rejected } = store.push(userId, events, false, Number.POSITIVE_INFINITY);

  if (rejected.length) throw new Error(`Unsubscribe event refused: ${rejected[0]!.reason}`);
}

/**
 * Sends the weekly email on Monday morning, and last week's on request. A row per user
 * and occasion records each attempt before it is made, so a restart neither skips nor
 * repeats a sent mail.
 */
export function createWeeklyMailWorker(
  db: Database,
  options: {
    store: EventStore;
    send: SendMail;
    deliveryAddress: (userId: string) => string | null;
    unsubscribeLink: (userId: string) => string;
    origin: string;
    now?: () => number;
    ready?: () => boolean;
  },
) {
  const now = options.now ?? Date.now;
  const controller = new AbortController();
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const rowOf = (userId: string, occasion: string) =>
    and(eq(weeklyMails.userId, userId), eq(weeklyMails.occasion, occasion));

  /** Request rows carry an HLC event ID as their occasion, weekly rows a date. */
  function requestsToday(userId: string) {
    return (
      db
        .select({ total: count() })
        .from(weeklyMails)
        .where(
          and(
            eq(weeklyMails.userId, userId),
            like(weeklyMails.occasion, "%:%"),
            gt(weeklyMails.createdAt, now() - 24 * hour),
          ),
        )
        .get()?.total ?? 0
    );
  }

  /** Record the next attempt, unless the occasion is finished or waits for its retry. */
  function claim(userId: string, occasion: string, requested: boolean) {
    return db.transaction((tx) => {
      const row = tx.select().from(weeklyMails).where(rowOf(userId, occasion)).get();

      if (
        row
          ? row.finishedAt !== null || row.attempts >= maxAttempts || row.nextAttemptAt > now()
          : requested && requestsToday(userId) >= requestsPerDay
      )
        return false;

      const attempts = (row?.attempts ?? 0) + 1;
      const values = { attempts, nextAttemptAt: now() + retryDelay(attempts) };

      tx.insert(weeklyMails)
        .values({ userId, occasion, createdAt: now(), ...values })
        .onConflictDoUpdate({ target: [weeklyMails.userId, weeklyMails.occasion], set: values })
        .run();

      return true;
    });
  }

  /** Also covers this week's Monday email, so a request just before it is not repeated. */
  function finish(userId: string, occasion: string, week: string) {
    db.transaction((tx) => {
      tx.update(weeklyMails)
        .set({ finishedAt: now() })
        .where(and(rowOf(userId, occasion), isNull(weeklyMails.finishedAt)))
        .run();

      if (occasion !== week)
        tx.insert(weeklyMails)
          .values({
            userId,
            occasion: week,
            createdAt: now(),
            attempts: 0,
            nextAttemptAt: 0,
            finishedAt: now(),
          })
          .onConflictDoUpdate({
            target: [weeklyMails.userId, weeklyMails.occasion],
            set: { finishedAt: now() },
          })
          .run();
    });
  }

  async function sendTo(userId: string, week: string) {
    const to = options.deliveryAddress(userId);

    if (to) {
      const events = options.store.all(userId);

      const content = weeklyMailContent(weeklyReport(project(events), week), {
        app: new URL("/vigla/", options.origin).href,
        unsubscribe: options.unsubscribeLink(userId),
      });

      await options.send({ to, ...content }, controller.signal);
    }
  }

  async function processDue() {
    if (options.ready && !options.ready()) return;

    const time = now();
    const week = weekStart(berlinDate(time));
    const dueAt = instantAt(week, sendHour);
    const weekly = time >= dueAt && time < dueAt + sendWindow;

    // Someone who switches the email on later gets the next one on Monday.
    const occasions = options.store.weeklyMailSettings().flatMap((entry) => {
      if (!entry.enabled) return [];
      const { userId, request, receivedAt } = entry;

      return [
        ...(request && request.receivedAt > time - sendWindow
          ? [{ userId, occasion: request.id, requested: true }]
          : []),
        ...(weekly && receivedAt < dueAt ? [{ userId, occasion: week, requested: false }] : []),
      ];
    });

    for (const { userId, occasion, requested } of occasions) {
      if (controller.signal.aborted) return;

      if (!claim(userId, occasion, requested)) continue;

      try {
        await sendTo(userId, week);
        finish(userId, occasion, week);
      } catch (error) {
        if (!controller.signal.aborted)
          console.error("Vigla weekly email failed", {
            error: error instanceof Error ? error.name : "unknown",
          });
      }
    }

    db.delete(weeklyMails)
      .where(lt(weeklyMails.createdAt, time - keepRows))
      .run();
  }

  function run(): Promise<void> {
    if (controller.signal.aborted) return Promise.resolve();

    running ??= processDue().finally(() => {
      running = undefined;
    });

    return running;
  }

  /** Run now without waiting; the next minute covers a request that arrives during a run. */
  const wake = () => {
    void run().catch(() => console.error("Vigla weekly email is unavailable"));
  };

  return {
    run,
    wake,
    start() {
      if (timer || controller.signal.aborted) return;

      wake();
      timer = setInterval(wake, minute);
      timer.unref();
    },
    async stop() {
      clearInterval(timer);
      controller.abort();
      await running;
    },
  };
}
