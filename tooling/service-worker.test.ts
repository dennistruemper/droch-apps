import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { assertServiceWorkerSyntax, buildServiceWorker } from "./service-worker.ts";

let root: string;

beforeAll(async () => {
  root = await mkdtemp(resolve(tmpdir(), "droch-sw-"));
  const out = resolve(root, "dist/client/demo");
  await mkdir(resolve(out, "assets"), { recursive: true });
  await mkdir(resolve(root, "apps/demo/src"), { recursive: true });
  await mkdir(resolve(root, "dist/client/modern"), { recursive: true });
  await mkdir(resolve(root, "apps/modern/src"), { recursive: true });
  // ES2024's regex set notation would need rewriting for older browsers.
  await writeFile(
    resolve(root, "apps/modern/src/sw.ts"),
    `(globalThis as Record<string, unknown>).letter = /[\\p{L}--[a-z]]/v.test("A");`,
  );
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

  it("fails the build when the bundled worker needs syntax newer than ES2023", async () => {
    await expect(
      buildServiceWorker({ root, appId: "modern", entry: "src/sw.ts", buildId: "b8" }),
    ).rejects.toThrow("uses syntax newer than es2023");
  });

  it("accepts ES2023 syntax and rejects explicit resource management", async () => {
    await expect(
      assertServiceWorkerSyntax(
        "class C { #x = [3, 1].toSorted(); static {} } console.log(new C()?.x ?? 0);",
        "sw.js",
      ),
    ).resolves.toBeUndefined();
    await expect(
      assertServiceWorkerSyntax("{ using x = { [Symbol.dispose]() {} }; }", "sw.js"),
    ).rejects.toThrow("uses syntax newer than es2023");
  });
});
