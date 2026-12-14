import * as v from "valibot";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import type { connectDatabase } from "@repo/shared/database";
import { readSessionCookie, setSessionCookie, type User } from "@repo/shared/auth";
import {
  appDefinition,
  statusSchema,
  syncLimits,
  syncRequestSchema,
  syncResponseSchema,
} from "../contracts/index.ts";
import { createEventStore } from "./store.ts";
import { createRateLimit } from "./rate-limit.ts";

export { appDefinition };

export { testAccounts, testScenarios, createTestSeeder, type TestScenarioId } from "./seed.ts";

export type ViglaOptions = {
  db: ReturnType<typeof connectDatabase>["db"];
  origin: string;
  cookieName: string;
  secureCookies: boolean;
  ready?: () => boolean;
  resolveUser?: (token: string | undefined) => User | null;
  /** Sliding sessions: Vigla's sync renews the shared session while it is used. */
  renewSession?: (token: string | undefined) => { user: User; renewed: boolean } | null;
  now?: () => number;
  /** Overrides `syncLimits.requestsPerMinute`, for tests. */
  requestsPerMinute?: number;
  /** Overrides `syncLimits.eventsPerUser`, for tests. */
  eventsPerUser?: number;
};

export function createRoutes(options?: ViglaOptions) {
  const routes = new Hono();
  routes.get("/status", (c) => c.json(v.parse(statusSchema, { app: "vigla", stage: "ready" })));

  if (!options) return routes;

  const now = options.now ?? Date.now;
  const store = createEventStore(options.db, { now });

  const rateLimit = createRateLimit({
    limit: options.requestsPerMinute ?? syncLimits.requestsPerMinute,
    windowMs: 60_000,
    now,
  });

  routes.onError((error, c) => {
    const reference = randomUUID();
    console.error("Vigla request failed", { reference, error: error.name });

    return c.json(
      {
        error: `Could not sync. Your changes stay on this device; if it keeps failing, share reference ${reference} with the site owner.`,
      },
      500,
    );
  });

  routes.use("/sync", async (c, next) => {
    c.header("Cache-Control", "no-store");

    if (options.ready && !options.ready())
      return c.json({ error: "Vigla storage is being updated. Try again shortly." }, 503);

    if (c.req.header("Origin") !== options.origin)
      return c.json({ error: "Invalid request origin" }, 403);
    await next();
  });
  routes.use(
    "/sync",
    bodyLimit({
      maxSize: syncLimits.bodyBytes,
      onError: (c) => c.json({ error: "Request too large" }, 413),
    }),
  );
  routes.post("/sync", async (c) => {
    const token = readSessionCookie(c, options.cookieName);

    const session = options.renewSession
      ? options.renewSession(token)
      : (() => {
          const user = options.resolveUser?.(token) ?? null;

          return user ? { user, renewed: false } : null;
        })();

    if (!session) return c.json({ error: "Sign in to sync Vigla." }, 401);

    if (session.renewed && token)
      setSessionCookie(c, options.cookieName, token, options.secureCookies);

    const allowed = rateLimit.take(session.user.id);

    if (!allowed.ok) {
      c.header("Retry-After", String(Math.ceil(allowed.retryAfterMs / 1000)));

      return c.json({ error: "Too many sync requests. Vigla retries automatically." }, 429);
    }

    const request = v.safeParse(syncRequestSchema, await c.req.json().catch(() => null));

    if (!request.success) return c.json({ error: "Invalid sync request" }, 400);

    // A tab of one user syncing with another user's cookie (shared browser) must
    // neither push into nor pull from the other account.
    if (request.output.expectedUserId !== session.user.id)
      return c.json({ error: "This browser is signed in to another account." }, 409);

    const { cursor, cursorId } = request.output;

    // A file restored from an older copy keeps its log ID but lacks this device's
    // later events: push nothing and let the device start over from cursor 0.
    if (cursor > 0 && cursorId && !store.knowsCursor(session.user.id, cursor, cursorId))
      return c.json(
        v.parse(syncResponseSchema, {
          logId: store.logId(),
          acknowledged: [],
          rejected: [],
          events: [],
          cursor: 0,
          hasMore: true,
          serverTime: now(),
          resetCursor: true,
        }),
      );

    const pushed = store.push(
      session.user.id,
      request.output.push,
      request.output.recoverConflicts,
      options.eventsPerUser,
    );

    // Each log line names the client build that sent the request, so a refusal or an
    // unreadable row can be traced to the app version involved.
    const { build } = request.output;

    if (pushed.skewed)
      console.warn("Vigla events with a skewed device clock", { build, count: pushed.skewed });

    if (pushed.rejected.length)
      console.warn("Vigla refused pushed events", {
        build,
        reasons: countBy(pushed.rejected.map((rejection) => rejection.reason)),
      });

    const { unreadable, ...pulled } = store.pull(session.user.id, cursor);

    for (const row of [...pushed.unreadable, ...unreadable])
      console.warn("Vigla skipped a stored event that no longer parses", { build, ...row });

    return c.json(
      v.parse(syncResponseSchema, {
        logId: store.logId(),
        acknowledged: pushed.acknowledged,
        rejected: pushed.rejected,
        ...(pushed.conflicts.length ? { conflicts: pushed.conflicts } : {}),
        ...pulled,
        serverTime: now(),
      }),
    );
  });

  return routes;
}

/** How often each value occurs: `{ invalid: 2, quota: 1 }`. */
function countBy(values: readonly string[]) {
  const counts: Record<string, number> = {};

  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;

  return counts;
}
