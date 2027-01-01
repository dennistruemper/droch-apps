import * as v from "valibot";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { User } from "@repo/shared/auth";
import { appDefinition, statisticsSchema, type Statistics } from "../contracts/index.ts";

export { appDefinition };

export type NombrojOptions = {
  cookieName: string;
  ready?: () => boolean;
  resolveUser?: (token: string | undefined) => User | null;
  /** Whether the signed-in user may see the statistics. */
  isAdmin?: (userId: string) => boolean;
  statistics?: () => Statistics;
};

export function createRoutes(options?: NombrojOptions) {
  const routes = new Hono();

  if (!options) return routes;

  routes.get("/statistics", (c) => {
    c.header("Cache-Control", "no-store");

    if (!options.statistics || (options.ready && !options.ready()))
      return c.json({ error: "Statistics storage is being updated. Try again shortly." }, 503);

    const user = options.resolveUser?.(getCookie(c, `${options.cookieName}_auth`));

    if (!user) return c.json({ error: "Sign in to see the statistics." }, 401);

    if (!options.isAdmin?.(user.id))
      return c.json({ error: "This account cannot see the statistics." }, 403);

    return c.json(v.parse(statisticsSchema, options.statistics()));
  });

  /** Lets the app list show its entry; always 200, since most visitors may not. */
  routes.get("/access", (c) => {
    c.header("Cache-Control", "no-store");

    const user =
      !options.ready || options.ready()
        ? options.resolveUser?.(getCookie(c, `${options.cookieName}_auth`))
        : null;

    return c.json({ allowed: Boolean(user && options.isAdmin?.(user.id)) });
  });

  return routes;
}

/** Test stages: an account the backend treats as an administrator. */
export const testAccounts = {
  scenarios: [
    { id: "owner", title: "Administrator", description: "Can open the statistics at /nombroj/." },
  ],
  createSeeder: () => () => 0,
} as const;

/** Test-stage addresses of the `owner` scenario, which are allowed in test mode. */
export const testAdministrator = /^nombroj\.owner(?:\.\d+)?@/u;
