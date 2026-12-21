import { randomUUID } from "node:crypto";
import type { connectDatabase } from "@repo/shared/database";
import type { Action } from "../contracts/index.ts";
import { createTeamService } from "./service.ts";

/** Test-stage scenarios that put a new account into a state worth reviewing. */
export const testScenarios = [
  {
    id: "guests",
    title: "Admin mit Personen ohne Konto",
    description:
      "Admin of one team with two upcoming games and two people without an account, one of whom already has answers.",
  },
] as const;

const day = 86_400_000;

/** Seeds through the team service, so scenarios pass the same checks as real commands. */
export function createTestSeeder(
  db: ReturnType<typeof connectDatabase>["db"],
  options: { secret?: string; now?: () => number },
) {
  const now = options.now ?? Date.now;

  return (scenario: string, userId: string) => {
    if (scenario !== "guests") throw new Error(`Unknown Kunludo scenario ${scenario}`);

    if (!options.secret) throw new Error("Kunludo test accounts need AUTH_SECRET");
    const service = createTeamService(db, { secret: options.secret, now });
    const user = { id: userId, name: testScenarios[0].title };
    let commands = 0;

    const send = (action: Action) => {
      commands++;

      return service.command(user, {
        commandId: randomUUID(),
        version: service.snapshot(user).version,
        action,
      });
    };

    const teamId = send({
      kind: "create-team",
      team: { name: "Herren 2", club: "TTC Musterstadt", needed: 4, timezone: "Europe/Berlin" },
    }).teamId!;

    const hour = Math.ceil(now() / 3_600_000) * 3_600_000;

    for (const [opponent, offset] of [
      ["TSV Nord", 3 * day],
      ["SV West", 10 * day],
    ] as const)
      send({
        kind: "create-game",
        teamId,
        game: {
          opponent,
          venue: "Sporthalle Mitte",
          home: true,
          window: { start: hour + offset, end: hour + offset + 3 * 3_600_000, buffer: 30 },
        },
      });

    for (const name of ["Opa Heinz", "Lena"]) send({ kind: "add-guest", teamId, name });

    const snapshot = service.snapshot(user),
      heinz = snapshot.teams[0]!.members.find((m) => m.name === "Opa Heinz")!;

    for (const game of snapshot.games)
      send({ kind: "set-answer", teamId, gameId: game.id, userId: heinz.id, answer: "yes" });
    send({ kind: "answer", teamId, gameId: snapshot.games[0]!.id, answer: "yes" });

    return commands;
  };
}

/** Kunludo's entry for the test accounts page, registered with the app. */
export const testAccounts = { scenarios: testScenarios, createSeeder: createTestSeeder };
