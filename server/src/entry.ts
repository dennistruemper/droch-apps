// The production executable contains no separate runtime, so it also provides the
// migration and healthcheck commands that compose runs.
const command = process.argv[2];

if (command === "migrate") await import("../../tooling/migrate.ts");
else if (command === "healthcheck") {
  const { probeReady } = await import("./runtime/index.ts");

  process.exit((await probeReady(process.env.PORT ?? "3000")) ? 0 : 1);
} else await import("./main.ts");

export {};
