import { describe, expect, it } from "vitest";
import { isSkipWaiting, route, staleCaches } from "./sw-routes.ts";

const origin = "https://apps.example";
const get = (path: string, mode = "cors") => ({ method: "GET", mode, url: `${origin}${path}` });

describe("service worker routing", () => {
  it("serves Vigla navigations from the shell and its files from the cache", () => {
    expect(route(get("/vigla/goal/preset:max-hang", "navigate"), origin)).toBe("shell");
    expect(route(get("/vigla/assets/index-abc.js"), origin)).toBe("cache-first");
    expect(route(get("/vigla/manifest.webmanifest"), origin)).toBe("cache-first");
  });

  it("never intercepts the API, sibling apps, other origins, writes or itself", () => {
    expect(route(get("/api/vigla/sync"), origin)).toBe("pass");
    expect(route(get("/api/auth/session"), origin)).toBe("pass");
    expect(route(get("/vortoj/", "navigate"), origin)).toBe("pass");
    expect(route(get("/viglant/", "navigate"), origin)).toBe("pass");
    expect(route(get("/vigla/sw.js"), origin)).toBe("pass");
    expect(route({ ...get("/vigla/"), method: "POST" }, origin)).toBe("pass");
    expect(
      route({ method: "GET", mode: "cors", url: "https://cdn.example/vigla/x.js" }, origin),
    ).toBe("pass");
  });

  it("drops only older Vigla caches", () => {
    expect(staleCaches(["vigla-shell-a", "vigla-shell-b", "vortoj-x"], "vigla-shell-b")).toEqual([
      "vigla-shell-a",
    ]);
  });

  it("recognises only the skip-waiting message", () => {
    expect(isSkipWaiting({ type: "skip-waiting" })).toBe(true);
    expect(isSkipWaiting({ type: "other" })).toBe(false);
    expect(isSkipWaiting("skip-waiting")).toBe(false);
  });
});
