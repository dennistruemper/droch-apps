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

export { appDefinition };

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
};

export function createRoutes(options?: ViglaOptions) {
  const routes = new Hono();
  routes.get("/status", (c) => c.json(statusSchema.parse({ app: "vigla", stage: "ready" })));

  if (!options) return routes;

  const now = options.now ?? Date.now;
  const store = createEventStore(options.db, { now });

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

    const request = syncRequestSchema.safeParse(await c.req.json().catch(() => null));

    if (!request.success) return c.json({ error: "Invalid sync request" }, 400);

    // A tab of one user syncing with another user's cookie (shared browser) must
    // neither push into nor pull from the other account.
    if (request.data.expectedUserId !== session.user.id)
      return c.json({ error: "This browser is signed in to another account." }, 409);

    const pushed = store.push(session.user.id, request.data.push, request.data.recoverConflicts);

    if (pushed.skewed)
      console.warn("Vigla events with a skewed device clock", { count: pushed.skewed });

    const pulled = store.pull(session.user.id, request.data.cursor);

    return c.json(
      syncResponseSchema.parse({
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
