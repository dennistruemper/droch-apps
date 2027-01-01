import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import { createApplication, homeId } from "./index.ts";
import { databaseDefinitions } from "../registry/index.ts";

describe("HTTP composition", () => {
  const app = createApplication({
    ready: async () => true,
    readFrontend: async (_id, path) =>
      path.includes(".") ? null : { body: "frontend", contentType: "text/html" },
  });

  it("mounts app APIs and redirects app roots", async () => {
    expect(await (await app.request("/api/poker/status")).json()).toEqual({
      app: "poker",
      stage: "foundation",
    });
    expect(await (await app.request("/api/vortoj/status")).json()).toEqual({
      app: "vortoj",
      stage: "foundation",
    });
    const response = await app.request("/poker");
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("/poker/");
  });
  it.each(["/api/poker/missing", "/api/unknown/", "/poker/assets/missing.js", "/unknown/"])(
    "does not turn %s into SPA HTML",
    async (path) => {
      expect((await app.request(path)).status).toBe(404);
    },
  );
  it("removes Observo routes, discovery and database registration", async () => {
    for (const path of [
      "/observo",
      "/observo/",
      "/api/observo/status",
      "/api/observo/sites",
      "/api/observo/activate",
    ]) {
      expect(
        (await app.request(path, { method: path.endsWith("activate") ? "POST" : "GET" })).status,
      ).toBe(404);
    }

    expect(await (await app.request("/")).text()).not.toContain("observo");
    expect(databaseDefinitions.map(({ id }) => id)).toEqual([
      "auth",
      "analytics",
      "kunludo",
      "poker",
      "vortoj",
      "vigla",
    ]);
  });
  it("serves Schlezaz without calling the database options provider", async () => {
    const composed = createApplication({
      ready: async () => true,
      readFrontend: async () => ({ body: "Schlezaz", contentType: "text/html" }),
      applicationOptions: (id) => {
        if (id === "schlezaz") throw new Error("A browser-only app has no database");

        return undefined!;
      },
    });

    const redirect = await composed.request("/schlezaz");
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe("/schlezaz/");
    expect(await (await composed.request("/schlezaz/")).text()).toBe("Schlezaz");
    expect((await composed.request("/api/schlezaz/status")).status).toBe(404);
    expect(databaseDefinitions.map(({ id }) => id)).not.toContain("schlezaz");
    expect(await (await composed.request("/")).text()).toContain('href="/schlezaz/"');
  });
  it("serves Enigmo QR targets without API or database provisioning", async () => {
    expect((await app.request("/enigmo")).headers.get("location")).toBe("/enigmo/");
    expect(await (await app.request("/enigmo/?code=YMIR")).text()).toBe("frontend");
    expect((await app.request("/api/enigmo/status")).status).toBe(404);
    expect(databaseDefinitions.map(({ id }) => id)).not.toContain("enigmo");
    expect(await (await app.request("/")).text()).toContain('href="/enigmo/"');
  });
  it("serves Kunludo under its new name without old planner aliases", async () => {
    expect(await (await app.request("/api/kunludo/status")).json()).toEqual({
      app: "kunludo",
      stage: "ready",
    });
    expect((await app.request("/zusammenspiel/")).status).toBe(404);
    expect((await app.request("/api/zusammenspiel/status")).status).toBe(404);
    const index = await (await app.request("/")).text();
    expect(index).toContain('href="/kunludo/"');
    expect(index).toContain("Kunludo");
    expect(index).not.toContain("Zusammenspiel");
  });
  it("keeps liveness separate from database readiness", async () => {
    const unready = createApplication({
      ready: async () => {
        throw new Error("database unavailable");
      },
      readFrontend: async () => null,
    });

    expect((await unready.request("/health/live")).status).toBe(200);
    expect((await unready.request("/health/ready")).status).toBe(503);
  });
  it("counts served pages for the statistics, except assets and Nombroj itself", async () => {
    const loads: { app: string; path: string; agent: string | undefined }[] = [];

    const counted = createApplication({
      ready: async () => true,
      readFrontend: async (_id, path) =>
        path.endsWith(".js")
          ? { body: "", contentType: "text/javascript" }
          : { body: "page", contentType: "text/html" },
      recordVisit: (load) =>
        loads.push({ app: load.app, path: load.path, agent: load.header("User-Agent") }),
    });

    const headers = { "User-Agent": "Browser" };

    await counted.request("/", { headers });
    await counted.request("/vortoj/room/1?x=1", { headers });
    await counted.request("/vortoj/assets/index.js", { headers });
    await counted.request("/nombroj/", { headers });

    expect(loads).toEqual([
      { app: homeId, path: "/", agent: "Browser" },
      { app: "vortoj", path: "/vortoj/room/1", agent: "Browser" },
    ]);
    // In the app list its entry stays hidden until the account turns out to have access.
    expect(await (await counted.request("/")).text()).toContain(
      '<article hidden data-access="/api/nombroj/access"><h2><a href="/nombroj/">',
    );
  });

  it("serves the privacy policy in German and links it from the app list", async () => {
    const redirect = await app.request("/datenschutz");
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe("/datenschutz/");

    const response = await app.request("/datenschutz/");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    const page = await response.text();
    expect(page).toContain('<html lang="de"');
    expect(page).toContain("<h1>Datenschutz</h1>");
    expect(page).toContain("§ 25 Abs. 2 Nr. 2 TDDDG");
    expect(page).toContain("Global Privacy Control");
    expect(await (await app.request("/")).text()).toContain('href="/datenschutz/"');
  });
  it("mounts the browser-only calculator without an API or database", async () => {
    expect((await app.request("/avantago")).headers.get("location")).toBe("/avantago/");
    expect((await app.request("/avantago/")).status).toBe(200);
    expect((await app.request("/api/avantago/status")).status).toBe(404);
    expect(databaseDefinitions.map((database) => database.id)).not.toContain("avantago");
    expect(await (await app.request("/")).text()).toContain('href="/avantago/"');
  });
});

describe("security headers", () => {
  const html = "<!doctype html><script>start()</script><div id=app></div>";
  const scriptHash = `'sha256-${createHash("sha256").update("start()").digest("base64")}'`;
  const servers: Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise((closed) => {
            server.closeAllConnections();
            server.close(closed);
          }),
      ),
    );
  });

  // Served through the Node adapter as in production: its lightweight responses
  // behave differently from the plain `Response` that `app.request` returns.
  const serve = async (contentSecurityPolicy?: boolean) => {
    const app = createApplication({
      ready: async () => true,
      readFrontend: async () => ({ body: html, contentType: "text/html; charset=utf-8" }),
      ...(contentSecurityPolicy === undefined ? {} : { contentSecurityPolicy }),
    });

    app.get("/test-stream", () => {
      const encoder = new TextEncoder();

      // Stays open like an app event stream; the test reads the first event only.
      return new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(encoder.encode("event: snapshot\n\n")),
        }),
        { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } },
      );
    });

    const listener = getRequestListener(app.fetch);
    const server = createServer((request, response) => void listener(request, response));
    servers.push(server);
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    // SAFETY: A server listening on a TCP port reports an AddressInfo, never a pipe name.
    const { port } = server.address() as AddressInfo;

    return (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
  };

  it.each([
    ["/vigla/", `'self' ${scriptHash}`],
    ["/vortoj/room/abc", `'self' ${scriptHash}`],
    ["/datenschutz/", "'self'"],
  ])("gives the HTML document %s a policy for its own scripts only", async (path, scripts) => {
    const response = await (await serve())(path);
    const policy = response.headers.get("Content-Security-Policy") ?? "";

    expect(policy.split("; ").slice(0, 2)).toEqual(["default-src 'self'", `script-src ${scripts}`]);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toMatch(/unsafe/);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Referrer-Policy")).toBe("same-origin");
    expect(await response.text()).toContain("<!doctype html>");
  });

  it("allows the app list its one script", async () => {
    const response = await (await serve())("/");
    const script = /<script>([\s\S]*)<\/script>/u.exec(await response.text())![1]!;
    const hash = createHash("sha256").update(script).digest("base64");

    expect(response.headers.get("Content-Security-Policy")).toContain(
      `script-src 'self' 'sha256-${hash}';`,
    );
  });

  it("leaves API responses and event streams unchanged apart from common headers", async () => {
    const request = await serve();
    const api = await request("/api/poker/status");

    expect(await api.json()).toEqual({ app: "poker", stage: "foundation" });
    expect(api.headers.get("Content-Security-Policy")).toBeNull();
    expect(api.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const stream = await request("/test-stream");

    expect(stream.headers.get("Content-Type")).toBe("text/event-stream");
    expect(stream.headers.get("Content-Security-Policy")).toBeNull();
    expect(stream.headers.get("Referrer-Policy")).toBe("same-origin");

    const reader = stream.body!.getReader();

    expect(new TextDecoder().decode((await reader.read()).value)).toBe("event: snapshot\n\n");
    await reader.cancel();
  });

  it("omits the policy for the development server only", async () => {
    const response = await (await serve(false))("/poker/");

    expect(response.headers.get("Content-Security-Policy")).toBeNull();
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
