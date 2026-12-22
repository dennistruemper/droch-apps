import { build as buildFrontend } from "vite";
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { applications, validateApplications } from "@repo/server/registry";
import { createRequire } from "node:module";
import { bunBundler } from "./bun-build.ts";
import { frontendConfig } from "./frontend.ts";
import { buildServiceWorker } from "./service-worker.ts";

const root = process.cwd();

validateApplications(applications);

await rm(resolve(root, "dist"), { recursive: true, force: true });

// One identifier per build lets clients and service workers detect new versions.
process.env.VITE_BUILD_ID ||= Date.now().toString(36);

for (const app of applications) {
  await buildFrontend(frontendConfig(resolve(root, "apps", app.id), app.id, root));

  if ("serviceWorker" in app)
    await buildServiceWorker({
      root,
      appId: app.id,
      entry: app.serviceWorker,
      buildId: process.env.VITE_BUILD_ID,
    });
}

await mkdir(resolve(root, "dist/server"), { recursive: true });

const frontendModule = resolve(root, "tooling/frontend.ts");

const result = await bunBundler().build({
  entrypoints: ["server/src/main.ts", "tooling/migrate.ts"],
  outdir: "dist/server",
  root,
  naming: "[name].mjs",
  target: "node",
  format: "esm",
  define: { "process.env.DROCH_BUILD": '"production"' },
  sourcemap: "linked",
  // Bun injects its own createRequire shim for CommonJS dependencies.
  external: ["vite", "@solidjs/vite-plugin"],
  plugins: [
    {
      name: "development-frontend-external",
      setup(builder) {
        builder.onResolve({ filter: /frontend\.ts$/ }, (args) => {
          const path = resolve(dirname(args.importer), args.path);

          return path === frontendModule ? { path: args.path, external: true } : undefined;
        });
      },
    },
  ],
});

if (!result.success) throw new AggregateError(result.logs, "Server bundle failed");

await cp(resolve(root, "shared/src/styles"), resolve(root, "dist/styles"), { recursive: true });

const requireShared = createRequire(resolve(root, "shared/package.json"));
const driver = requireShared.resolve("better-sqlite3");

await mkdir(resolve(root, "dist/native"), { recursive: true });

// better-sqlite3 13 ships platform-specific N-API binaries in the package.
await cp(
  resolve(dirname(driver), `../prebuilds/${process.platform}-${process.arch}.node`),
  resolve(root, "dist/native/better_sqlite3.node"),
);
