import * as v from "valibot";
import { snapshotSchema, roomListSchema, savedTileSetSchema } from "../contracts/index.ts";
import { api } from "./api.ts";
import type { Command, Message } from "./lobby-model.ts";

export async function execute(
  command: Exclude<Command, { kind: "navigate" }>,
  signal: AbortSignal,
): Promise<Message> {
  switch (command.kind) {
    case "load": {
      const [sets, rooms] = await Promise.all([
        api("/tile-sets", undefined, "GET", signal),
        api("/rooms", undefined, "GET", signal),
      ]);

      return {
        kind: "loaded",
        id: command.id,
        data: {
          sets: v.parse(v.array(savedTileSetSchema), sets),
          rooms: v.parse(roomListSchema, rooms),
        },
      };
    }

    case "create": {
      const room = v.parse(
        snapshotSchema,
        await api(
          "/rooms",
          { title: command.title, tileSetId: command.tileSetId, playerName: command.playerName },
          "POST",
          signal,
        ),
      );

      return { kind: "created", id: command.id, roomId: room.id };
    }
  }
}
