import type { RoomSnapshot, RoundAlertChange, RoundAlertPreferences } from "../contracts/index.ts";

type Save =
  | { status: "idle" }
  | { status: "saving"; change: RoundAlertChange }
  | { status: "failed"; error: string };

export type Model =
  | { status: "waiting" }
  | { status: "joined"; room: RoomSnapshot; save: Save }
  | { status: "expired" };

export type Message =
  | { kind: "snapshot"; room: RoomSnapshot; hidden: boolean }
  | { kind: "change"; change: RoundAlertChange }
  | { kind: "saved"; room: RoomSnapshot; hidden: boolean }
  | { kind: "saveFailed"; error: string }
  | { kind: "expired" };

export type Command =
  | { kind: "save"; change: RoundAlertChange }
  | { kind: "alert"; room: RoomSnapshot; preferences: RoundAlertPreferences };

export function preferences(model: Extract<Model, { status: "joined" }>): RoundAlertPreferences {
  const saved = model.room.you.roundAlerts;

  if (model.save.status !== "saving") return saved;
  const { preference, enabled } = model.save.change;

  return { ...saved, [preference]: enabled };
}

export function update(model: Model, message: Message): { model: Model; command?: Command } {
  if (model.status === "expired") return { model };

  if (message.kind === "expired") return { model: { status: "expired" } };

  if (message.kind === "snapshot" && model.status === "waiting") {
    return { model: { status: "joined", room: message.room, save: { status: "idle" } } };
  }

  if (model.status !== "joined") return { model };

  switch (message.kind) {
    case "change":
      if (model.save.status === "saving") return { model };

      return {
        model: { ...model, save: { status: "saving", change: message.change } },
        command: { kind: "save", change: message.change },
      };
    case "saveFailed":
      if (model.save.status !== "saving") return { model };

      return { model: { ...model, save: { status: "failed", error: message.error } } };
    case "saved":
    case "snapshot": {
      if (message.kind === "saved" && model.save.status !== "saving") return { model };
      const room = message.room.version > model.room.version ? message.room : model.room;

      if (message.kind === "snapshot" && room === model.room) return { model };

      const next = {
        ...model,
        room,
        save: message.kind === "saved" ? ({ status: "idle" } as const) : model.save,
      };

      if (message.hidden && room.round > model.room.round) {
        return { model: next, command: { kind: "alert", room, preferences: preferences(next) } };
      }

      return { model: next };
    }
  }
}
