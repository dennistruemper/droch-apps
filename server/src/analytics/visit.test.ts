import { describe, expect, it } from "vitest";
import { classify, dayOf, daysEndingWith, normalizePath, type PageLoad } from "./visit.ts";

const origin = "https://apps.example.test";
const browser = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

const load = (headers: Record<string, string>, path = "/vortoj/"): PageLoad => ({
  app: "vortoj",
  path,
  header: (name) => headers[name],
});

describe("visit classification", () => {
  it("counts a browser opening a page, keyed by address and browser", () => {
    expect(
      classify(
        load({
          "User-Agent": browser,
          "Sec-Fetch-Dest": "document",
          "CF-Connecting-IP": "203.0.113.7",
          "X-Forwarded-For": "198.51.100.1",
          Referer: "https://www.search.example/?q=vortoj",
        }),
        origin,
      ),
    ).toEqual({
      app: "vortoj",
      path: "/vortoj/",
      referrer: "search.example",
      device: "desktop",
      identity: `203.0.113.7\n${browser}`,
    });
  });

  it("falls back to the first forwarded address and detects phones", () => {
    const visit = classify(
      load({
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148",
        "X-Forwarded-For": "198.51.100.1, 10.0.0.2",
      }),
      origin,
    );

    expect(visit?.identity.split("\n")[0]).toBe("198.51.100.1");
    expect(visit?.device).toBe("mobile");
  });

  it.each([
    ["Global Privacy Control", { "Sec-GPC": "1" }],
    ["Do Not Track", { DNT: "1" }],
    ["a service worker or prefetch", { "Sec-Fetch-Dest": "empty" }],
  ])("does not count when the browser sends %s", (_name, headers) => {
    expect(classify(load({ "User-Agent": browser, ...headers }), origin)).toBeNull();
  });

  it.each([
    "",
    "Googlebot/2.1 (+http://www.google.com/bot.html)",
    "Mozilla/5.0 HeadlessChrome/140.0",
    "curl/8.7.1",
    "Uptime-Kuma/1.23",
  ])("ignores automated clients such as %j", (agent) => {
    expect(classify(load({ "User-Agent": agent }), origin)).toBeNull();
  });

  it("treats links within the site and unusual referrers as direct visits", () => {
    for (const referrer of [`${origin}/poker/`, "android-app://com.example", "not a url"])
      expect(classify(load({ "User-Agent": browser, Referer: referrer }), origin)?.referrer).toBe(
        null,
      );
  });

  it("groups paths by screen instead of by record", () => {
    expect(normalizePath("/vortoj/room/0b5a4f62-4c1e-4a8e-9a43-0f4d2b9c8e11")).toBe(
      "/vortoj/room/:id",
    );
    expect(normalizePath("/kunludo/team/42/")).toBe("/kunludo/team/:id/");
    expect(normalizePath(`/poker/${"x".repeat(300)}`).length).toBeLessThanOrEqual(120);
  });
});

describe("days", () => {
  it("uses the calendar day in Germany", () => {
    expect(dayOf(Date.parse("2026-12-14T23:30:00Z"))).toBe("2026-12-15");
    expect(dayOf(Date.parse("2026-07-01T21:59:00Z"))).toBe("2026-07-01");
  });

  it("lists a period across month ends", () => {
    expect(daysEndingWith("2026-03-01", 3)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});
