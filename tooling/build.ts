import { build as buildFrontend } from "vite";
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { applications, validateApplications } from "@repo/server/registry";
import { spawnSync } from "node:child_process";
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

// One executable serves the apps and runs migrations and healthchecks (see entry.ts).
const compiled = spawnSync(
  "bun",
  [
    "build",
    "--compile",
    "--aot",
    "--trim",
    "server/src/entry.ts",
    "--outfile",
    "dist/server/server",
    "--define",
    'process.env.DROCH_BUILD="production"',
    // Development-only modules; the production path never imports them.
    "--external",
    "vite",
    "--external",
    "@solidjs/vite-plugin",
    "--external",
    "*/tooling/frontend.ts",
  ],
  { cwd: root, stdio: "inherit" },
);

if (compiled.status !== 0) throw new Error("Server executable build failed");

await cp(resolve(root, "shared/src/styles"), resolve(root, "dist/styles"), { recursive: true });
