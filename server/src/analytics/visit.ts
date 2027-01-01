// Pure rules for which page loads count and which details are kept.

/** A page load as the backend sees it, before anything is stored. */
export type PageLoad = {
  app: string;
  path: string;
  header: (name: string) => string | undefined;
};

/** What is kept about one counted page load; the address and browser only feed the hash. */
export type Visit = {
  app: string;
  path: string;
  referrer: string | null;
  device: "mobile" | "desktop";
  identity: string;
};

const bots =
  /bot|crawl|spider|slurp|scrap|fetch|preview|headless|monitor|uptime|lighthouse|curl|wget|python|java\/|go-http|httpclient|okhttp|axios|node/iu;

const identifier =
  /^(?:[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|\d+|[\da-z_-]{20,})$/iu;

/** Collapses IDs such as room UUIDs so paths group by screen, not by record. */
export function normalizePath(path: string) {
  const segments = path
    .split("/")
    .map((segment) => (identifier.test(segment) ? ":id" : segment.slice(0, 40)));

  return segments.join("/").slice(0, 120);
}

/** The referring site's host, or null for direct visits and links within this site. */
export function referrerDomain(referrer: string | undefined, origin: string) {
  if (!referrer) return null;

  try {
    const url = new URL(referrer);

    if (url.origin === origin || !["http:", "https:"].includes(url.protocol)) return null;

    return url.hostname.replace(/^www\./u, "").slice(0, 100);
  } catch {
    return null;
  }
}

/**
 * The visit to count, or null when the load is not a person opening a page or the
 * browser objects through Global Privacy Control or Do Not Track.
 */
export function classify(load: PageLoad, origin: string): Visit | null {
  const agent = load.header("User-Agent") ?? "";
  const destination = load.header("Sec-Fetch-Dest");

  if (load.header("Sec-GPC") === "1" || load.header("DNT") === "1") return null;

  if (destination !== undefined && destination !== "document") return null;

  if (!agent || bots.test(agent)) return null;

  // Cloudflare forwards the visitor's address; without it the proxy chain's first entry.
  const address =
    load.header("CF-Connecting-IP") ?? load.header("X-Forwarded-For")?.split(",")[0]?.trim() ?? "";

  return {
    app: load.app,
    path: normalizePath(load.path),
    referrer: referrerDomain(load.header("Referer"), origin),
    device: /mobi|android|iphone|ipad/iu.test(agent) ? "mobile" : "desktop",
    identity: `${address}\n${agent}`,
  };
}

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar day in Germany, as `YYYY-MM-DD`. */
export const dayOf = (time: number) => dayFormat.format(time);

/** The `count` days ending with `last`, oldest first. */
export function daysEndingWith(last: string, count: number) {
  const end = Date.parse(`${last}T00:00:00Z`);

  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}
