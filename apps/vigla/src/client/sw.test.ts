import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** In-memory CacheStorage with the members the worker uses. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();

  const key = (input: { url: string } | string) =>
    new URL(typeof input === "string" ? input : input.url, origin).href;

  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);

    return {
      addAll: async (urls: string[]) => {
        for (const url of urls) store.set(key(url), new Response(`precached ${url}`));
      },
      match: async (request: { url: string } | string) => store.get(key(request))?.clone(),
      put: async (request: { url: string }, response: Response) => {
        store.set(key(request), response);
      },
    };
  };

  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: { url: string } | string, options: { cacheName: string }) =>
      stores.get(options.cacheName)?.get(key(request))?.clone(),
  };
}

const origin = "https://apps.example";
const listeners = new Map<string, (event: unknown) => void>();
const caches = fakeCaches();

const network = vi.fn<(request: { url: string }) => Promise<Response>>(
  async (request) => new Response(`network ${request.url}`),
);

const skipWaiting = vi.fn<() => Promise<void>>(async () => {});
const claim = vi.fn<() => Promise<void>>(async () => {});

beforeAll(async () => {
  vi.stubGlobal("serviceWorkerBuildId", "b2");
  vi.stubGlobal("serviceWorkerPrecache", ["/vigla/index.html", "/vigla/assets/app.js"]);
  vi.stubGlobal("caches", caches);
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("self", {
    location: { origin },
    skipWaiting,
    clients: { claim },
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  });
  await import("./sw.ts");
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function lifecycle(type: "install" | "activate") {
  let done: Promise<unknown> = Promise.resolve();
  listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => (done = promise) });

  return done;
}

async function request(path: string, mode: RequestMode = "cors", method = "GET") {
  const captured: { response?: Promise<Response> } = {};

  const event = {
    // Request objects cannot be constructed in navigate mode, so the event carries a plain one.
    request: { url: `${origin}${path}`, method, mode },
    respondWith: (value: Promise<Response>) => {
      captured.response = value;
    },
  };

  listeners.get("fetch")!(event);

  return captured.response ? (await captured.response).text() : null;
}

describe("Vigla service worker", () => {
  it("precaches the build and removes only older Vigla caches on activation", async () => {
    await caches.open("vigla-shell-b1");
    await caches.open("vortoj-data");
    await lifecycle("install");
    expect([...caches.stores.get("vigla-shell-b2")!.keys()]).toEqual([
      `${origin}/vigla/index.html`,
      `${origin}/vigla/assets/app.js`,
    ]);

    await lifecycle("activate");
    expect(await caches.keys()).toEqual(["vortoj-data", "vigla-shell-b2"]);
    expect(claim).toHaveBeenCalledOnce();
  });

  it("serves Vigla navigations from the cached shell, even offline", async () => {
    network.mockClear();
    expect(await request("/vigla/goal/preset:max-hang", "navigate")).toBe(
      "precached /vigla/index.html",
    );
    expect(network).not.toHaveBeenCalled();
  });

  it("caches new assets after the first network response", async () => {
    network.mockClear();
    expect(await request("/vigla/assets/late.js")).toBe(`network ${origin}/vigla/assets/late.js`);
    expect(await request("/vigla/assets/late.js")).toBe(`network ${origin}/vigla/assets/late.js`);
    expect(network).toHaveBeenCalledOnce();

    // Other Vigla files fall through to the network without being stored.
    expect(await request("/vigla/icons/new.png")).toBe(`network ${origin}/vigla/icons/new.png`);
    expect(await request("/vigla/icons/new.png")).toBe(`network ${origin}/vigla/icons/new.png`);
    expect(network).toHaveBeenCalledTimes(3);
  });

  it("leaves the API and sibling apps to the browser", async () => {
    expect(await request("/api/vigla/sync", "cors", "POST")).toBeNull();
    expect(await request("/api/auth/session")).toBeNull();
    expect(await request("/vortoj/", "navigate")).toBeNull();
  });

  it("activates a waiting version only when the page asks", () => {
    listeners.get("message")!({ data: { type: "other" } });
    expect(skipWaiting).not.toHaveBeenCalled();
    listeners.get("message")!({ data: { type: "skip-waiting" } });
    expect(skipWaiting).toHaveBeenCalledOnce();
  });
});
