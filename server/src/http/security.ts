import { createHash } from "node:crypto";

/**
 * Headers sent with every response. Files keep their declared type, and other sites
 * never see a path, which can carry a room or join code.
 */
export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
} as const;

/**
 * The bodies of a document's inline classic and module scripts, in the form the
 * browser hashes them: the raw text between the tags with line breaks normalized.
 */
export function inlineScripts(html: string) {
  const scripts: string[] = [];
  const withoutComments = html.replaceAll(/<!--[\s\S]*?-->/g, "");

  for (const [, attributes = "", body = ""] of withoutComments.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
  )) {
    if (!/(?:^|\s)src\s*=/i.test(attributes)) scripts.push(body.replaceAll(/\r\n?/g, "\n"));
  }

  return scripts;
}

/**
 * The Content-Security-Policy for one HTML document. Only same-origin files and the
 * document's own inline scripts, identified by hash, may run; attacker-supplied
 * markup or script text has no matching hash. Directives without a default-src
 * fallback (base-uri, form-action, frame-ancestors) are listed explicitly.
 */
export function contentSecurityPolicy(html: string) {
  const hashes = [...new Set(inlineScripts(html))].map(
    (script) => `'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`,
  );

  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(" "),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
