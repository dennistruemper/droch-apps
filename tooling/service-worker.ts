import { build } from "esbuild";
import { readdir } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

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

  await build({
    entryPoints: [resolve(options.root, "apps", options.appId, options.entry)],
    outfile: resolve(outdir, "sw.js"),
    bundle: true,
    platform: "browser",
    target: "es2023",
    format: "iife",
    minify: true,
    logLevel: "silent",
    define: {
      serviceWorkerBuildId: JSON.stringify(options.buildId),
      serviceWorkerPrecache: JSON.stringify(precache),
    },
  });

  return precache;
}
