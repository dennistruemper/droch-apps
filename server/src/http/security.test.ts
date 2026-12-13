import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { contentSecurityPolicy, inlineScripts } from "./security.ts";

const directives = (policy: string) =>
  new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...values] = directive.split(" ");

      return [name, values] as const;
    }),
  );

const hash = (script: string) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

describe("Content-Security-Policy", () => {
  it("allows only same-origin code and forbids framing, plugins and base changes", () => {
    const policy = directives(contentSecurityPolicy("<p>No scripts</p>"));

    expect(Object.fromEntries(policy)).toEqual({
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "object-src": ["'none'"],
      "base-uri": ["'none'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"],
    });
  });

  it("hashes inline scripts but not external, commented-out or attribute-named ones", () => {
    const html = [
      '<script type="module" src="/a.js"></script>',
      '<script data-src="x">first()</script>',
      "<!-- <script>commented()</script> -->",
      "<SCRIPT>\r\nsecond()\r\n</script >",
      "<script>first()</script>",
    ].join("");

    expect(inlineScripts(html)).toEqual(["first()", "\nsecond()\n", "first()"]);
    expect(directives(contentSecurityPolicy(html)).get("script-src")).toEqual([
      "'self'",
      hash("first()"),
      hash("\nsecond()\n"),
    ]);
  });

  // The policy is derived from the served body, so editing Vigla's pre-paint theme
  // script cannot leave a stale hash behind.
  it("matches the browser's hash of Vigla's theme script", () => {
    const html = readFileSync(resolve(import.meta.dirname, "../../../apps/vigla/index.html"), {
      encoding: "utf8",
    });

    const body = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];

    expect(body).toContain("droch:vigla:theme");
    expect(directives(contentSecurityPolicy(html)).get("script-src")).toEqual([
      "'self'",
      hash(body!),
    ]);
  });
});
