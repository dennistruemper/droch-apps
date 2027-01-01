import * as v from "valibot";
import { createEventStreams } from "@repo/shared/events";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import type { connectDatabase } from "@repo/shared/database";
import type { User } from "@repo/shared/auth";
import { validate } from "@repo/shared/validation";
import {
  appDefinition,
  statusSchema,
  createRoomSchema,
  joinRoomSchema,
  tileSetSchema,
  commandSchema,
} from "../contracts/index.ts";
import { createVortojService, VortojError } from "./service.ts";

export { appDefinition };

export { accountIds } from "./accounts.ts";

export type VortojOptions = {
  db: ReturnType<typeof connectDatabase>["db"];
  origin: string;
  cookieName: string;
  secureCookies: boolean;
  ready?: () => boolean;
  resolveUser?: (token: string | undefined) => User | null;
  registerCleanup?: (cleanup: () => void) => void;
};

export function createRoutes(options?: VortojOptions) {
  const routes = new Hono();
  routes.get("/status", (c) =>
    c.json(v.parse(statusSchema, { app: "vortoj", stage: "foundation" })),
  );

  if (!options) return routes;

  const service = createVortojService(options.db),
    listeners = new Map<string, Set<() => void>>(),
    streams = createEventStreams();

  const resolveUser = (c: Parameters<typeof getCookie>[0]) =>
    options.resolveUser?.(getCookie(c, `${options.cookieName}_auth`));

  const user = (c: Parameters<typeof getCookie>[0]): User => {
    const value = resolveUser(c);

    if (!value) throw new VortojError("Sign in to play Vortoj.", 401);

    return value;
  };

  const publish = (id: string) => {
    for (const send of listeners.get(id) ?? []) send();
  };

  options.registerCleanup?.(streams.close);
  routes.onError((error, c) => {
    if (error instanceof VortojError) return c.json({ error: error.message }, error.status);
    const reference = randomUUID();
    console.error("Vortoj request failed", { reference, error: error.name });

    return c.json(
      {
        error: `Could not complete this game request. Try again; if it keeps failing, share reference ${reference} with the site owner.`,
      },
      500,
    );
  });

  const protect = async (c: Parameters<typeof getCookie>[0], next: () => Promise<void>) => {
    c.header("Cache-Control", "no-store");

    if (options.ready && !options.ready())
      return c.json({ error: "Game storage is being updated. Try again shortly." }, 503);

    if (c.req.method !== "GET" && c.req.header("Origin") !== options.origin)
      return c.json({ error: "Invalid request origin" }, 403);
    const user = resolveUser(c);

    if (!user) return c.json({ error: "Sign in to play Vortoj." }, 401);
    await next();
  };

  for (const path of ["/rooms", "/rooms/*", "/tile-sets", "/tile-sets/*"])
    routes.use(path, protect);
  routes.use(
    "*",
    bodyLimit({ maxSize: 16384, onError: (c) => c.json({ error: "Request too large" }, 413) }),
  );
  routes.get("/tile-sets", (c) => c.json(service.sets(user(c))));
  routes.post("/tile-sets", async (c) => {
    const value = validate(tileSetSchema, await c.req.json().catch(() => null), "Check your tiles");

    if (!value.success) return c.json({ error: value.message }, 400);

    return c.json(service.saveSet(user(c), value.output), 201);
  });
  routes.post("/tile-sets/:id", async (c) => {
    const value = validate(tileSetSchema, await c.req.json().catch(() => null), "Check your tiles");

    if (!value.success) return c.json({ error: value.message }, 400);

    return c.json(service.saveSet(user(c), value.output, c.req.param("id")));
  });
  routes.delete("/tile-sets/:id", (c) => {
    service.deleteSet(user(c), c.req.param("id"));

    return c.json({ ok: true });
  });
  routes.get("/rooms", (c) => c.json(service.list(user(c))));
  routes.post("/rooms", async (c) => {
    const value = v.safeParse(createRoomSchema, await c.req.json().catch(() => null));

    if (!value.success) return c.json({ error: "Enter a room name and select a tile set" }, 400);

    return c.json(
      service.create(user(c), value.output.title, value.output.tileSetId, value.output.playerName),
      201,
    );
  });
  routes.get("/rooms/:id/info", (c) => c.json(service.info(c.req.param("id"))));
  routes.get("/rooms/:id", (c) => c.json(service.snapshot(c.req.param("id"), user(c))));
  routes.post("/rooms/:id/join", async (c) => {
    const input = v.safeParse(joinRoomSchema, await c.req.json().catch(() => null));

    if (!input.success)
      return c.json({ error: "Enter your name for this game (1–32 characters)." }, 400);
    const value = service.join(c.req.param("id"), user(c), input.output.playerName);
    publish(value.id);

    return c.json(value);
  });
  routes.post("/rooms/:id/command", async (c) => {
    const command = v.safeParse(commandSchema, await c.req.json().catch(() => null));

    if (!command.success)
      return c.json({ error: "Invalid game action. Check your tiles and try again." }, 400);
    const value = service.command(c.req.param("id"), user(c), command.output);
    publish(value.id);

    return c.json(value);
  });
  routes.get("/rooms/:id/events", (c) => {
    const id = c.req.param("id"),
      initial = user(c);

    service.snapshot(id, initial);

    return streams.response({
      signal: c.req.raw.signal,
      interval: 5000,
      slowReader: "skip",
      subscribe(send) {
        const callbacks = listeners.get(id) ?? new Set<() => void>();
        listeners.set(id, callbacks);
        callbacks.add(send);

        return () => {
          callbacks.delete(send);

          if (!callbacks.size) listeners.delete(id);
        };
      },
      send({ write, close }) {
        try {
          const user = resolveUser(c);

          if (!user || user.id !== initial.id) throw new VortojError("Sign in again", 401);
          const snapshot = service.snapshot(id, user);
          write(`id: ${snapshot.version}\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
        } catch (error) {
          const event =
            error instanceof VortojError && error.status === 404 ? "removed" : "expired";

          write(`event: ${event}\ndata: {}\n\n`);
          close();
        }
      },
    });
  });

  return routes;
}
