import { Hono } from "hono";
import { applications, validateApplications, type ApplicationOptions } from "../registry/index.ts";
import { contentSecurityPolicy, securityHeaders } from "./security.ts";
import { privacyPath, privacyRoutes } from "../privacy/index.ts";
import type { PageLoad } from "../analytics/index.ts";

/** The app list at `/`, counted like an app in the visitor statistics. */
export const homeId = "home";

/**
 * Shows the unlisted entries to accounts that may open them. The session cookie only
 * reaches `/api`, so the page asks there. `pageshow` also fires when the browser
 * restores the page after signing in or out.
 */
const revealEntries = `addEventListener("pageshow", () => {
  for (const entry of document.querySelectorAll("[data-access]"))
    fetch(entry.dataset.access)
      .then((response) => response.json())
      .then(({ allowed }) => { entry.hidden = allowed !== true; })
      .catch(() => { entry.hidden = true; });
});`;

export type FrontendResponse = { body: Uint8Array | string; contentType: string };

export type FrontendReader = (appId: string, pathname: string) => Promise<FrontendResponse | null>;

export function createApplication(options: {
  authRoutes?: Hono;
  ready: () => Promise<boolean>;
  readFrontend: FrontendReader;
  applicationOptions?: (id: string) => ApplicationOptions;
  /** Test stages only: the test accounts page, also linked from the app list. */
  testAccountRoutes?: Hono;
  /** Counts a served page for the visitor statistics. */
  recordVisit?: (load: PageLoad) => void;
  /** Off only for the Vite development server, whose injected client needs inline code. */
  contentSecurityPolicy?: boolean;
}) {
  validateApplications(applications);
  const app = new Hono();

  const record = (app: string, request: Request) => {
    options.recordVisit?.({
      app,
      path: new URL(request.url).pathname,
      header: (name) => request.headers.get(name) ?? undefined,
    });
  };

  app.use(async (context, next) => {
    await next();

    // Every HTML document gets a policy derived from its own body, so the hashes of
    // inline scripts always match what is served. The document is rebuilt because
    // the Node adapter's lightweight responses ignore header writes after a body read.
    if (
      options.contentSecurityPolicy !== false &&
      context.res.headers.get("Content-Type")?.startsWith("text/html")
    ) {
      const html = await context.res.text();
      const headers = new Headers(context.res.headers);

      headers.set("Content-Security-Policy", contentSecurityPolicy(html));
      context.res = new Response(html, { status: context.res.status, headers });
    }

    for (const [name, value] of Object.entries(securityHeaders))
      context.res.headers.set(name, value);
  });
  app.onError((error, context) => {
    console.error("Request failed", error.name);

    return context.json({ error: "Internal server error" }, 500);
  });
  app.get("/health/live", (context) => context.json({ status: "ok" }));
  app.get("/health/ready", async (context) => {
    try {
      const ready = await options.ready();

      return context.json({ status: ready ? "ready" : "not-ready" }, ready ? 200 : 503);
    } catch {
      return context.json({ status: "not-ready" }, 503);
    }
  });

  if (options.authRoutes) app.route("/api/auth", options.authRoutes);

  if (options.testAccountRoutes) {
    app.get("/test-accounts", (c) => c.redirect("/test-accounts/", 308));
    app.route("/", options.testAccountRoutes);
  }

  app.route("/", privacyRoutes());

  app.get("/words", (c) => c.redirect("/vortoj/", 308));
  app.get("/words/*", (c) => c.redirect(c.req.path.replace(/^\/words/, "/vortoj"), 308));

  for (const application of applications) {
    if ("createRoutes" in application) {
      app.route(
        `/api/${application.id}`,
        application.createRoutes(options.applicationOptions?.(application.id)),
      );
    }

    app.get(`/${application.id}`, (context) => context.redirect(`/${application.id}/`, 308));
    app.get(`/${application.id}/*`, async (context) => {
      const frontend = await options.readFrontend(application.id, context.req.path);

      if (!frontend) return context.notFound();

      if (frontend.contentType.startsWith("text/html") && !("unlisted" in application))
        record(application.id, context.req.raw);
      context.header("Content-Type", frontend.contentType);
      context.header(
        "Cache-Control",
        /\/assets\//.test(context.req.path) ? "public, max-age=31536000, immutable" : "no-cache",
      );

      return new Response(
        typeof frontend.body === "string" ? frontend.body : new Uint8Array(frontend.body),
        { headers: context.res.headers },
      );
    });
  }

  app.get("/", (context) => {
    record(homeId, context.req.raw);

    return context.html(`<!doctype html>
<html lang="en" data-theme="paper"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Droch apps</title><link rel="icon" type="image/svg+xml" href="/styles/favicon.svg"><link rel="stylesheet" href="/styles/index.css"></head>
<body><header><strong>Droch apps</strong><small>A little collection of hobby apps</small></header>
<main><h1>Explore the apps.</h1>${applications
      .map(
        (application) =>
          `<article${"unlisted" in application ? ` hidden data-access="/api/${application.id}/access"` : ""}><h2><a href="/${application.id}/">${application.title}</a></h2><p>${application.description}</p></article>`,
      )
      .join(
        "",
      )}${options.testAccountRoutes ? `<article><h2><a href="/test-accounts/">Test accounts</a></h2></article>` : ""}</main><footer><a href="${privacyPath}" lang="de">Datenschutz</a></footer><script>${revealEntries}</script></body></html>`);
  });
  app.get("/styles/*", async (context) => {
    const stylesheet = await options.readFrontend("styles", context.req.path);

    if (!stylesheet) return context.notFound();
    context.header("Content-Type", stylesheet.contentType);

    return new Response(
      typeof stylesheet.body === "string" ? stylesheet.body : new Uint8Array(stylesheet.body),
      { headers: context.res.headers },
    );
  });

  return app;
}
