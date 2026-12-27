import type { Server } from "node:http";
import type { ViteDevServer } from "vite";
import { createAuthService, createAuthRoutes, testAccountDomain } from "@repo/shared/auth";
import { createMailSender, createTestMailSender, skipDomains } from "@repo/shared/mail";
import { connectDatabase } from "@repo/shared/database";
import { createApplication } from "./http/index.ts";
import { readConfiguration, accountPolicy } from "./config/index.ts";
import { createFrontendReader } from "./frontend/index.ts";
import { startTestAccounts } from "./test-accounts/index.ts";
import { bunRequestHandler } from "./runtime/index.ts";
import { applications, databaseDefinitions, type ApplicationOptions } from "./registry/index.ts";

const configuration = readConfiguration(process.env);
const root = process.cwd();
const cleanupHandlers = new Set<() => void | Promise<void>>();

const databases = databaseDefinitions.map(({ id }) => ({
  id,
  connection: connectDatabase(configuration.DATA_DIRECTORY, id, { mustExist: true }),
  migrationsFolder: `${root}/migrations/${id}`,
}));

const development =
  process.env.DROCH_BUILD !== "production" && configuration.NODE_ENV === "development";

const developmentServers = new Map<string, ViteDevServer>();

// Vite's middleware needs node:http, so development keeps it; production uses Bun.serve.
const developmentServer: Server | null = development
  ? (await import("node:http")).createServer()
  : null;

if (developmentServer) {
  const { createServer: createViteServer } = await import("vite");
  const { frontendConfig } = await import("../../tooling/frontend.ts");
  const path = await import("node:path");

  for (const application of applications) {
    const vite = await createViteServer({
      ...frontendConfig(path.resolve(root, "apps", application.id), application.id, root),
      appType: "custom",
      server: {
        middlewareMode: true,
        fs: { allow: [root] },
        watch: { usePolling: true, interval: 500 },
        hmr: {
          server: developmentServer,
          path: `/${application.id}/hmr`,
          clientPort: new URL(configuration.APP_ORIGIN).port
            ? Number(new URL(configuration.APP_ORIGIN).port)
            : 80,
        },
      },
    });

    developmentServers.set(application.id, vite);
  }
}

const readFrontend = createFrontendReader({
  root,
  development,
  ...(development
    ? {
        async transformHtml(appId: string, pathname: string, html: string) {
          const vite = developmentServers.get(appId);

          if (!vite) throw new Error("Missing development frontend");

          return vite.transformIndexHtml(pathname, html);
        },
      }
    : {}),
});

const authDatabase = databases.find((database) => database.id === "auth")!;
const policy = accountPolicy(configuration);

const mailSender = policy.sendMail
  ? createMailSender({
      ...(configuration.MAILTRAP_TOKEN ? { token: configuration.MAILTRAP_TOKEN } : {}),
      ...(configuration.MAIL_FROM ? { from: configuration.MAIL_FROM } : {}),
      ...(configuration.MAILTRAP_SANDBOX_ID
        ? { sandboxId: configuration.MAILTRAP_SANDBOX_ID }
        : {}),
    })
  : createTestMailSender();

// Test accounts sign in with the test code; their domain never receives mail.
const sendMail = policy.testMode ? skipDomains(mailSender, [testAccountDomain]) : mailSender;

const auth =
  configuration.AUTH_SECRET && policy.ready
    ? createAuthService({
        db: authDatabase.connection.db,
        secret: configuration.AUTH_SECRET,
        testMode: policy.testMode,
        mailDelivery: policy.sendMail,
        send: sendMail,
      })
    : null;

// Test stages: scenario accounts, seeded on first start. Never blocks the start.
const testAccountRoutes =
  auth && policy.testMode
    ? startTestAccounts({
        auth,
        origin: configuration.APP_ORIGIN,
        ...(configuration.AUTH_SECRET ? { secret: configuration.AUTH_SECRET } : {}),
        databaseFor: (appId) => databases.find((database) => database.id === appId)!.connection.db,
        ready: () =>
          databases.every(({ connection, migrationsFolder }) => connection.ready(migrationsFolder)),
      })
    : null;

const applicationOptions = (id: string): ApplicationOptions => {
  const database = databases.find((entry) => entry.id === id);

  if (!database) throw new Error(`Missing database for ${id}`);

  return {
    db: database.connection.db,
    ...(configuration.AUTH_SECRET ? { joinSecret: configuration.AUTH_SECRET } : {}),
    resolveUser: (token) => auth?.lookup(token) ?? null,
    ...(id === "vigla"
      ? {
          renewSession: (token: string | undefined) => auth?.renew(token) ?? null,
          ...(auth && configuration.AUTH_SECRET
            ? {
                weeklyMail: {
                  send: sendMail,
                  deliveryAddress: (userId: string) => auth.deliveryAddress(userId),
                  secret: configuration.AUTH_SECRET,
                },
              }
            : {}),
        }
      : {}),
    ...(id === "kunludo"
      ? { sendMail, deliveryAddress: (userId: string) => auth?.deliveryAddress(userId) ?? null }
      : {}),
    ready: () => database.connection.ready(database.migrationsFolder),
    origin: configuration.APP_ORIGIN,
    cookieName: configuration.SESSION_COOKIE_NAME,
    secureCookies: configuration.NODE_ENV === "production",
    registerCleanup: (cleanup) => {
      cleanupHandlers.add(cleanup);
    },
  };
};

const app = createApplication({
  authRoutes: createAuthRoutes({
    service: auth,
    origin: configuration.APP_ORIGIN,
    cookieName: configuration.SESSION_COOKIE_NAME,
    secure: configuration.NODE_ENV === "production",
    ready: () => authDatabase.connection.ready(authDatabase.migrationsFolder),
  }),
  ready: async () =>
    databases.every(({ connection, migrationsFolder }) => connection.ready(migrationsFolder)),
  readFrontend,
  applicationOptions,
  ...(testAccountRoutes ? { testAccountRoutes } : {}),
  contentSecurityPolicy: !development,
});

let stopServer: (force: boolean) => Promise<void>;

if (developmentServer) {
  const { getRequestListener } = await import("@hono/node-server");
  const listener = getRequestListener(app.fetch);

  developmentServer.on("request", (request, response) => {
    const originalUrl = request.url;
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const vite = [...developmentServers].find(([id]) => pathname.startsWith(`/${id}/`))?.[1];

    if (vite)
      vite.middlewares(request, response, () => {
        request.url = originalUrl;
        void listener(request, response);
      });
    else void listener(request, response);
  });

  developmentServer.listen(configuration.PORT, "0.0.0.0", () =>
    console.log(`Droch apps listening on ${configuration.APP_ORIGIN}`),
  );

  stopServer = async (force) => {
    if (force) developmentServer.closeAllConnections();
    else {
      await Promise.all([...developmentServers.values()].map((vite) => vite.close()));
      await new Promise<void>((resolveClose) => developmentServer.close(() => resolveClose()));
    }
  };
} else {
  const server = Bun.serve({
    port: configuration.PORT,
    hostname: "0.0.0.0",
    // Bun closes sockets after 10 s without data by default, which would cut off
    // slow handlers such as a delayed mail send. Event streams disable it per request.
    idleTimeout: 30,
    fetch: bunRequestHandler(app.fetch),
  });

  stopServer = (force) => server.stop(force);
  console.log(`Droch apps listening on ${configuration.APP_ORIGIN}`);
}

let shutdownPromise: Promise<void> | undefined;

async function shutdown() {
  await Promise.all([...cleanupHandlers].map(async (cleanup) => cleanup()));

  const deadline = setTimeout(() => void stopServer(true), 5000);

  deadline.unref();
  await stopServer(false);
  clearTimeout(deadline);

  for (const { connection } of databases) connection.close();
}

// Bun's watch mode keeps the process alive after the event loop drains.
// Repeated signals wait for the first graceful shutdown instead of exiting early.
function exitAfterShutdown() {
  shutdownPromise ??= shutdown();
  void shutdownPromise.then(() => process.exit(0));
}

process.on("SIGTERM", exitAfterShutdown);

process.on("SIGINT", exitAfterShutdown);
