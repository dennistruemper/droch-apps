// The production executable contains no separate runtime, so it also provides the
// migration and healthcheck commands that compose runs.
const command = process.argv[2];

if (command === "migrate") await import("../../tooling/migrate.ts");
else if (command === "healthcheck") {
  const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? "3000"}/health/ready`, {
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);

  process.exit(response?.ok ? 0 : 1);
} else await import("./main.ts");

export {};
