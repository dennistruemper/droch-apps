import * as v from "valibot";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import type { User } from "@repo/shared/auth";
import {
  appDefinition,
  objectionSchema,
  statisticsSchema,
  type Statistics,
} from "../contracts/index.ts";

export { appDefinition };

export type NombrojOptions = {
  cookieName: string;
  ready?: () => boolean;
  resolveUser?: (token: string | undefined) => User | null;
  /** Whether the signed-in user may see the statistics. */
  isAdmin?: (userId: string) => boolean;
  statistics?: () => Statistics;
  /** False when no account has this address. */
  setObjection?: (email: string, objects: boolean) => boolean;
  origin?: string;
};

export function createRoutes(options?: NombrojOptions) {
  const routes = new Hono();

  if (!options) return routes;

  /** The response for anyone who may not use the statistics, or null for administrators. */
  function refusal(c: Context) {
    c.header("Cache-Control", "no-store");

    if (options?.ready && !options.ready())
      return c.json({ error: "Statistics storage is being updated. Try again shortly." }, 503);

    const user = options?.resolveUser?.(getCookie(c, `${options.cookieName}_auth`));

    if (!user) return c.json({ error: "Sign in to see the statistics." }, 401);

    if (!options?.isAdmin?.(user.id))
      return c.json({ error: "This account cannot see the statistics." }, 403);

    return null;
  }

  const { statistics, setObjection } = options;

  if (statistics)
    routes.get("/statistics", (c) => refusal(c) ?? c.json(v.parse(statisticsSchema, statistics())));

  if (setObjection)
    routes.post(
      "/objections",
      bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "Request too large" }, 413) }),
      async (c) => {
        if (c.req.header("Origin") !== options.origin)
          return c.json({ error: "Invalid request origin" }, 403);

        const refused = refusal(c);

        if (refused) return refused;

        const parsed = v.safeParse(objectionSchema, await c.req.json().catch(() => null));

        if (!parsed.success) return c.json({ error: "Enter a valid email address." }, 400);

        if (!setObjection(parsed.output.email, parsed.output.objects))
          return c.json({ error: "No account has this email address." }, 404);

        return c.body(null, 204);
      },
    );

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
