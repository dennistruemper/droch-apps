import {
  appDefinition as kunludo,
  accountIds as kunludoAccountIds,
  createRoutes as createKunludoRoutes,
  testAccounts as kunludoTestAccounts,
  type KunludoOptions,
} from "@repo/kunludo/server";
import {
  appDefinition as nombroj,
  createRoutes as createNombrojRoutes,
  testAccounts as nombrojTestAccounts,
  type NombrojOptions,
} from "@repo/nombroj/server";
import { appDefinition as enigmo } from "@repo/enigmo/contracts";
import { appDefinition as avantago } from "@repo/avantago/contracts";
import { appDefinition as fiberEmpire } from "@repo/fiber-empire/contracts";
import { appDefinition as schlezaz } from "@repo/schlezaz/contracts";
import {
  appDefinition as poker,
  accountIds as pokerAccountIds,
  createRoutes as createPokerRoutes,
} from "@repo/poker/server";
import {
  appDefinition as words,
  accountIds as wordsAccountIds,
  createRoutes as createWordsRoutes,
} from "@repo/vortoj/server";
import {
  appDefinition as vigla,
  accountIds as viglaAccountIds,
  createRoutes as createViglaRoutes,
  testAccounts as viglaTestAccounts,
} from "@repo/vigla/server";

import type { connectDatabase } from "@repo/shared/database";

type Listed = { id: string; title: string; testAccounts?: unknown };

/** What an entry provides. A listed app with server routes must report its accounts. */
type RegistryEntry =
  | (Listed & { createRoutes?: never })
  | (Listed & { createRoutes: unknown; unlisted: true })
  | (Listed & {
      createRoutes: unknown;
      /** Accounts with data in the app, or null when it has no sign-in. */
      accountIds: (db: ReturnType<typeof connectDatabase>["db"]) => string[] | null;
    });

// The only application registration list. Build, development, HTTP mounting and the
// test accounts page (an app's optional `testAccounts`) use it.
export const applications = [
  {
    ...kunludo,
    createRoutes: createKunludoRoutes,
    accountIds: kunludoAccountIds,
    testAccounts: kunludoTestAccounts,
  },
  { ...poker, createRoutes: createPokerRoutes, accountIds: pokerAccountIds },
  { ...words, createRoutes: createWordsRoutes, accountIds: wordsAccountIds },
  {
    ...vigla,
    createRoutes: createViglaRoutes,
    accountIds: viglaAccountIds,
    testAccounts: viglaTestAccounts,
  },
  schlezaz,
  enigmo,
  avantago,
  fiberEmpire,
  { ...nombroj, createRoutes: createNombrojRoutes, testAccounts: nombrojTestAccounts },
] as const satisfies readonly RegistryEntry[];

export function validateApplications(apps: readonly { id: string }[]) {
  const seen = new Set<string>();

  for (const app of apps) {
    if (!/^[a-z][a-z0-9-]*$/.test(app.id) || seen.has(app.id)) {
      throw new Error(`Invalid or duplicate application ID: ${app.id}`);
    }

    seen.add(app.id);
  }
}

// Server-backed apps own databases; browser-only entries need no storage.
// Auth and analytics are shared; the unlisted Nombroj app only reads analytics.
export const databaseDefinitions = [
  { id: "auth", schema: "./shared/src/auth/schema.ts" },
  { id: "analytics", schema: "./server/src/analytics/schema.ts" },
  ...applications
    .filter((app) => "createRoutes" in app && !("unlisted" in app))
    .map((app) => ({
      id: app.id,
      schema: `./apps/${app.id}/src/server/schema.ts`,
    })),
] as const;

import type { PokerOptions } from "@repo/poker/server";
import type { VortojOptions } from "@repo/vortoj/server";
import type { ViglaOptions } from "@repo/vigla/server";

export type ApplicationOptions = PokerOptions &
  Pick<VortojOptions, "resolveUser"> &
  Pick<ViglaOptions, "renewSession" | "weeklyMail"> &
  Pick<KunludoOptions, "joinSecret" | "sendMail" | "deliveryAddress"> &
  Pick<NombrojOptions, "isAdmin" | "statistics" | "setObjection">;
