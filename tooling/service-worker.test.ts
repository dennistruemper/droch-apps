import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { buildServiceWorker } from "./service-worker.ts";

let root: string;

beforeAll(async () => {
  root = await mkdtemp(resolve(tmpdir(), "droch-sw-"));
  const out = resolve(root, "dist/client/demo");
  await mkdir(resolve(out, "assets"), { recursive: true });
  await mkdir(resolve(root, "apps/demo/src"), { recursive: true });
  await writeFile(resolve(out, "index.html"), "<p>demo</p>");
  await writeFile(resolve(out, "assets/app-1.js"), "");
  await writeFile(resolve(out, "assets/app-1.js.map"), "{}");
  // A worker left over from a previous build is not precached by the new one.
  await writeFile(resolve(out, "sw.js"), "old");

  await writeFile(
    resolve(root, "apps/demo/src/sw.ts"),
    `declare const serviceWorkerBuildId: string;
declare const serviceWorkerPrecache: readonly string[];
(globalThis as Record<string, unknown>).result = [serviceWorkerBuildId, serviceWorkerPrecache];`,
  );
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("service worker build step", () => {
  it("bundles the worker with the build ID and the built files except maps and itself", async () => {
    const precache = await buildServiceWorker({
      root,
      appId: "demo",
      entry: "src/sw.ts",
      buildId: "b7",
    });

    expect(precache).toEqual(["/demo/assets/app-1.js", "/demo/index.html"]);

    const script = await readFile(resolve(root, "dist/client/demo/sw.js"), "utf8");
    const scope: { result?: unknown } = {};
    runInNewContext(script, scope);
    expect(scope.result).toEqual(["b7", precache]);
  });
});
