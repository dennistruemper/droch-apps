import * as v from "valibot";
import { createAppStorage } from "@repo/shared/storage";
import { appDefinition } from "../contracts/index.ts";
import { newGame, savedSchema } from "../domain/index.ts";
import type { Command, Message } from "./game-model.ts";

export function execute(command: Command): Message | null {
  if (command.kind === "confirm-reset")
    return window.confirm("Reset the game? All progress will be lost.")
      ? { kind: "reset-confirmed" }
      : null;

  try {
    const storage = createAppStorage(appDefinition.id, window.localStorage);

    if (command.kind === "save") {
      storage.set("game", JSON.stringify({ version: 1, game: command.game }));

      return null;
    }

    const raw = storage.get("game");
    const game = raw === null ? newGame() : v.parse(savedSchema, JSON.parse(raw)).game;

    return { kind: "loaded", game, warning: "", now: Date.now() };
  } catch {
    return command.kind === "load"
      ? {
          kind: "loaded",
          game: newGame(),
          warning: "Your saved game couldn't be loaded, so this is a new one.",
          now: Date.now(),
        }
      : { kind: "storage-failed" };
  }
}
