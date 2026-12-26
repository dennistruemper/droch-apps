import * as v from "valibot";
import { createAppStorage } from "@repo/shared/storage";
import { appDefinition } from "../contracts/index.ts";
import { animalStyle, newGame, savedSchema } from "../domain/index.ts";
import type { Command, Message } from "./game-model.ts";

export function execute(command: Command): Message | null {
  if (command.kind === "confirm-reset")
    return window.confirm("Reset the game? All progress will be lost.")
      ? { kind: "reset-confirmed" }
      : null;

  let chosenStyle = animalStyle(null);
  let gatherButton: boolean | null = null;

  try {
    const storage = createAppStorage(appDefinition.id, window.localStorage);

    if (command.kind === "save") {
      storage.set("game", JSON.stringify({ version: 1, game: command.game }));

      return null;
    }

    if (command.kind === "save-style") {
      storage.set("animal-style", command.style);

      return null;
    }

    if (command.kind === "save-button") {
      storage.set("gather-button", command.shown ? "shown" : "hidden");

      return null;
    }

    chosenStyle = animalStyle(storage.get("animal-style"));
    const button = storage.get("gather-button");
    gatherButton = button === "shown" ? true : button === "hidden" ? false : null;
    const raw = storage.get("game");
    const game = raw === null ? newGame() : v.parse(savedSchema, JSON.parse(raw)).game;

    return { kind: "loaded", game, chosenStyle, gatherButton, warning: "", now: Date.now() };
  } catch {
    if (command.kind === "load")
      return {
        kind: "loaded",
        game: newGame(),
        chosenStyle,
        gatherButton,
        warning: "Your saved game couldn't be loaded, so this is a new one.",
        now: Date.now(),
      };

    // Without storage a changed setting still lasts until the page is closed.
    return command.kind === "save" ? { kind: "storage-failed" } : null;
  }
}
