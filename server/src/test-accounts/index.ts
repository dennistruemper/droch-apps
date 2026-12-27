import * as v from "valibot";
import { Hono } from "hono";
import { randomBytes } from "node:crypto";
import type { connectDatabase } from "@repo/shared/database";
import { testAccountDomain, type AuthService, type TestAccount } from "@repo/shared/auth";
import { requestCodeSchema } from "@repo/shared/contracts/auth";
import { applications } from "../registry/index.ts";

export type TestScenario = { id: string; title: string; description: string };

/** One app's scenarios and the function that writes one into a new account. */
export type TestScenarioSource = {
  appId: string;
  appTitle: string;
  scenarios: readonly TestScenario[];
  /** Writes the scenario's data for the user and returns how many records it wrote. */
  seed: (scenarioId: string, userId: string) => number;
};

type Database = ReturnType<typeof connectDatabase>["db"];

/** What an app registers as `testAccounts` in the application registry. */
export type AppTestAccounts = {
  scenarios: readonly TestScenario[];
  createSeeder: (
    db: Database,
    options: { deviceId: () => string; secret?: string },
  ) => (scenarioId: string, userId: string) => number;
};

/** Checks a registry entry's shape where it is used. */
const registered = (entry: AppTestAccounts) => entry;

type Auth = Pick<
  AuthService,
  "testAccounts" | "createTestAccount" | "deleteTestAccount" | "readdressTestAccount"
>;

/** Copies of one scenario a preview may hold, so a public preview cannot be filled up. */
export const copiesPerScenario = 50;

/** Copies for real addresses since the start; they are not listed, so they count apart. */
export const addressedCopies = 50;

const routeSchema = v.object({
  app: v.pipe(v.string(), v.regex(/^[a-z][a-z0-9-]*$/u)),
  scenario: v.pipe(v.string(), v.regex(/^[a-z][a-z0-9-]*$/u)),
});

/**
 * Test stages only: scenario accounts (`<app>.<scenario>[.<n>]@<test domain>`),
 * created on first start and on demand from the test accounts page.
 */
export function createTestAccounts(options: {
  auth: Auth;
  sources: readonly TestScenarioSource[];
  origin: string;
  now?: () => number;
  log?: (message: string, details: Record<string, unknown>) => void;
}) {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message, details) => console.info(message, details));

  let addressed = 0;

  const copies = (accounts: readonly TestAccount[], base: string) => {
    const pattern = new RegExp(`^${base.replaceAll(".", "\\.")}(?:\\.\\d+)?@`, "u");

    return accounts.filter((account) => pattern.test(account.email));
  };

  function find(appId: string, scenarioId: string) {
    const source = options.sources.find((entry) => entry.appId === appId);
    const scenario = source?.scenarios.find((entry) => entry.id === scenarioId);

    return source && scenario ? { source, scenario } : null;
  }

  /** A new account with the scenario's data; an account whose seed failed is removed. */
  function create(source: TestScenarioSource, scenario: TestScenario) {
    const account = options.auth.createTestAccount(
      `${source.appId}.${scenario.id}`,
      scenario.title,
    );

    try {
      return { account, records: source.seed(scenario.id, account.id) };
    } catch (error) {
      options.auth.deleteTestAccount(account.id);
      throw error;
    }
  }

  return {
    /** Create the first account of every scenario that has none yet. */
    seedMissing() {
      const started = performance.now();
      const accounts = options.auth.testAccounts();
      let created = 0;
      let records = 0;

      for (const source of options.sources)
        for (const scenario of source.scenarios) {
          if (copies(accounts, `${source.appId}.${scenario.id}`).length) continue;
          records += create(source, scenario).records;
          created++;
        }

      const milliseconds = Math.round(performance.now() - started);

      if (created) log("Test accounts seeded", { accounts: created, records, milliseconds });

      return { created, records, milliseconds };
    },
    routes() {
      // Mounted at the root; the page keeps the trailing slash of app URLs.
      const routes = new Hono();

      routes.use("/test-accounts/*", async (c, next) => {
        c.header("Cache-Control", "no-store");

        if (c.req.method !== "GET" && c.req.header("Origin") !== options.origin)
          return c.text("Invalid request origin", 403);
        await next();
      });
      routes.get("/test-accounts/", (c) => {
        const created = c.req.query("created");
        const own = c.req.query("own") !== undefined;

        return c.html(
          page(options.sources, options.auth.testAccounts(), now(), copies, created ?? null, own),
        );
      });
      routes.post("/test-accounts/:app/:scenario", async (c) => {
        const route = v.safeParse(routeSchema, c.req.param());
        const found = route.success ? find(route.output.app, route.output.scenario) : null;

        if (!found) return c.text("Unknown scenario", 404);
        const base = `${found.source.appId}.${found.scenario.id}`;

        if (copies(options.auth.testAccounts(), base).length >= copiesPerScenario)
          return c.text(
            `This preview already has ${copiesPerScenario} copies of the scenario.`,
            409,
          );

        const entered = (await c.req.parseBody()).email;
        const address = entered ? v.safeParse(requestCodeSchema, { email: entered }) : null;

        if (address && (!address.success || address.output.email.endsWith(`@${testAccountDomain}`)))
          return c.text("Enter a valid email address.", 400);

        if (address && addressed >= addressedCopies)
          return c.text("This preview has no more copies for own addresses.", 409);

        const started = performance.now();
        const { account, records } = create(found.source, found.scenario);

        if (address) {
          addressed++;

          if (!options.auth.readdressTestAccount(account.id, address.output.email)) {
            options.auth.deleteTestAccount(account.id);

            return c.text("This address already has an account on this preview.", 409);
          }
        }

        log("Test account created", {
          scenario: base,
          records,
          milliseconds: Math.round(performance.now() - started),
        });

        // The page is public, so it never shows a real address.
        if (address) return c.redirect("/test-accounts/?own", 303);

        return c.redirect(`/test-accounts/?created=${encodeURIComponent(account.email)}`, 303);
      });

      return routes;
    },
  };
}

function escape(text: string) {
  return text.replace(
    /[&<>"']/gu,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function age(createdAt: number, now: number) {
  const minutes = Math.round((createdAt - now) / 60000);

  if (minutes > -60) return relative.format(minutes, "minute");

  const hours = Math.round(minutes / 60);

  return hours > -24
    ? relative.format(hours, "hour")
    : relative.format(Math.round(hours / 24), "day");
}

function page(
  sources: readonly TestScenarioSource[],
  accounts: readonly TestAccount[],
  now: number,
  copies: (accounts: readonly TestAccount[], base: string) => TestAccount[],
  created: string | null,
  own: boolean,
) {
  // Only scenario accounts are confirmed, so other test-domain accounts stay unlisted.
  const createdAccount = sources
    .flatMap((source) =>
      source.scenarios.flatMap((scenario) => copies(accounts, `${source.appId}.${scenario.id}`)),
    )
    .find((account) => account.email === created);

  const sections = sources
    .map(
      (source) =>
        `<section><h2><a href="/${source.appId}/">${escape(source.appTitle)}</a></h2>${source.scenarios
          .map((scenario) => {
            const list = copies(accounts, `${source.appId}.${scenario.id}`);

            return `<article><h3>${escape(scenario.title)}</h3><p>${escape(scenario.description)}</p><ul>${list
              .map(
                (account) =>
                  `<li><code>${escape(account.email)}</code> · created ${age(account.createdAt, now)}</li>`,
              )
              .join(
                "",
              )}</ul><form method="post" action="/test-accounts/${source.appId}/${scenario.id}"><label>Your email (optional, to receive its mail)<input type="email" name="email" autocomplete="email"></label><button type="submit">Create a fresh copy</button></form></article>`;
          })
          .join("")}</section>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en" data-theme="paper"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test accounts · Droch apps</title><link rel="icon" type="image/svg+xml" href="/styles/favicon.svg"><link rel="stylesheet" href="/styles/index.css"></head>
<body><header><strong><a href="/">Droch apps</a></strong></header>
<main><h1>Test accounts</h1><p>Sign in with code <code>9999</code>. The listed accounts receive no email.</p>${own ? `<p role="status">Created. Sign in with your email address.</p>` : ""}${createdAccount ? `<p role="status">Created <code>${escape(createdAccount.email)}</code>.</p>` : ""}${sections}</main></body></html>`;
}

/**
 * The test stage's scenario accounts from every registered app's `testAccounts`,
 * seeded when migrations are complete at start. A seeding failure is logged and
 * never stops the start.
 */
export function startTestAccounts(options: {
  auth: Auth;
  origin: string;
  databaseFor: (appId: string) => Database;
  ready: () => boolean;
  /** The server's AUTH_SECRET, for apps whose seeds derive keys from it. */
  secret?: string;
}) {
  const sources = applications.flatMap((app): TestScenarioSource[] =>
    "testAccounts" in app
      ? [
          {
            appId: app.id,
            appTitle: app.title,
            scenarios: registered(app.testAccounts).scenarios,
            seed: registered(app.testAccounts).createSeeder(options.databaseFor(app.id), {
              deviceId: () => `seed${randomBytes(6).toString("hex")}`,
              ...(options.secret ? { secret: options.secret } : {}),
            }),
          },
        ]
      : [],
  );

  const accounts = createTestAccounts({ auth: options.auth, origin: options.origin, sources });

  if (!options.ready())
    console.warn("Test accounts not seeded: migrations are incomplete; retried at the next start");
  else
    try {
      accounts.seedMissing();
    } catch (error) {
      console.error("Test account seeding failed", error instanceof Error ? error.message : error);
    }

  return accounts.routes();
}
