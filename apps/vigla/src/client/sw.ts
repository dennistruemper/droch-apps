import { cachePrefix, isSkipWaiting, route, shellPath, staleCaches } from "./sw-routes.ts";

/** Injected by the build step after Vite has written the client files. */
declare const serviceWorkerBuildId: string;
declare const serviceWorkerPrecache: readonly string[];

// The project compiles with DOM types; the worker needs only these members.
type WaitUntil = { waitUntil(promise: Promise<unknown>): void };

type FetchEvent = Event &
  WaitUntil & { request: Request; respondWith(response: Promise<Response>): void };

type MessageEvent = Event & { data: unknown };

type WorkerScope = {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(
    type: "install" | "activate",
    listener: (event: Event & WaitUntil) => void,
  ): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
};

// Shadows the DOM-typed global with the worker members used here.
declare const self: WorkerScope;
const worker = self;
const cacheName = `${cachePrefix}${serviceWorkerBuildId}`;

worker.addEventListener("install", (event) => {
  // A new worker waits until the page offers the update; it never takes over mid-session.
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...serviceWorkerPrecache])));
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(staleCaches(names, cacheName).map((name) => caches.delete(name))),
      )
      .then(() => worker.clients.claim()),
  );
});

worker.addEventListener("message", (event) => {
  if (isSkipWaiting(event.data)) void worker.skipWaiting();
});

async function fromCache(request: Request) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) return cached;
  const response = await fetch(request);

  if (response.ok && new URL(request.url).pathname.startsWith("/vigla/assets/"))
    await cache.put(request, response.clone());

  return response;
}

async function shell(request: Request) {
  const cached = await caches.match(shellPath, { cacheName });

  return cached ?? fetch(request);
}

worker.addEventListener("fetch", (event) => {
  const kind = route(event.request, worker.location.origin);

  if (kind === "shell") event.respondWith(shell(event.request));
  else if (kind === "cache-first") event.respondWith(fromCache(event.request));
});
