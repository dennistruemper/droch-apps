/** Cache names carry the build so activation can drop every older shell. */
export const cachePrefix = "vigla-shell-";

export const shellPath = "/vigla/index.html";

export type Route = "shell" | "cache-first" | "pass";

/**
 * Only Vigla's own files are served from the cache. The API, sibling apps and
 * other origins always go to the network untouched.
 */
export function route(
  request: { method: string; mode: string; url: string },
  origin: string,
): Route {
  if (request.method !== "GET") return "pass";
  const url = new URL(request.url);

  if (url.origin !== origin || !url.pathname.startsWith("/vigla/")) return "pass";

  if (url.pathname === "/vigla/sw.js") return "pass";

  if (request.mode === "navigate") return "shell";

  return "cache-first";
}

export function staleCaches(names: readonly string[], current: string) {
  return names.filter((name) => name.startsWith(cachePrefix) && name !== current);
}

export function isSkipWaiting(data: unknown) {
  return (
    typeof data === "object" && data !== null && "type" in data && data.type === "skip-waiting"
  );
}
