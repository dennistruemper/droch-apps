import { readdir, readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { transformWithOxc } from "vite";
import { bunBundler } from "./bun-build.ts";

/** Oldest syntax the shipped workers may use; Bun.build does not lower syntax. */
export const serviceWorkerSyntaxTarget = "es2023";

/**
 * Reject a bundle that needs lowering for the syntax target. Oxc prints the same
 * code for both targets unless it had to rewrite newer syntax. Syntax Oxc cannot
 * lower, such as regex modifiers, prints unchanged and is not detected.
 */
export async function assertServiceWorkerSyntax(script: string, file: string) {
  const [target, latest] = await Promise.all([
    transformWithOxc(script, file, { target: serviceWorkerSyntaxTarget }),
    transformWithOxc(script, file, { target: "esnext" }),
  ]);

  if (target.code !== latest.code)
    throw new Error(
      `${file} uses syntax newer than ${serviceWorkerSyntaxTarget}; rewrite it for older browsers`,
    );
}

/** Every built file an app's worker should precache, as absolute URL paths. */
export async function precacheList(outdir: string, appId: string) {
  const files = await readdir(outdir, { recursive: true, withFileTypes: true });

  return files
    .filter((file) => file.isFile() && !file.name.endsWith(".map"))
    .map((file) => relative(outdir, resolve(file.parentPath, file.name)).split(sep).join("/"))
    .filter((path) => path !== "sw.js")
    .map((path) => `/${appId}/${path}`)
    .sort();
}

/**
 * Bundle an app's worker after Vite so it can precache the exact files just
 * written. The worker reads `serviceWorkerBuildId` and `serviceWorkerPrecache`.
 */
export async function buildServiceWorker(options: {
  root: string;
  appId: string;
  entry: string;
  buildId: string;
}) {
  const outdir = resolve(options.root, "dist/client", options.appId);
  const precache = await precacheList(outdir, options.appId);

  const result = await bunBundler().build({
    entrypoints: [resolve(options.root, "apps", options.appId, options.entry)],
    outdir,
    naming: "sw.js",
    target: "browser",
    format: "iife",
    minify: true,
    define: {
      serviceWorkerBuildId: JSON.stringify(options.buildId),
      serviceWorkerPrecache: JSON.stringify(precache),
    },
  });

  if (!result.success) throw new AggregateError(result.logs, "Service worker bundle failed");
  const file = resolve(outdir, "sw.js");
  await assertServiceWorkerSyntax(await readFile(file, "utf8"), file);

  return precache;
}
