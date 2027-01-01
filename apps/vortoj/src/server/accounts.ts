import { union } from "drizzle-orm/sqlite-core";
import type { connectDatabase } from "@repo/shared/database";
import { members, rooms, tileSets } from "./schema.ts";

/** Accounts that joined or own a room, or saved a tile set. */
export function accountIds(db: ReturnType<typeof connectDatabase>["db"]) {
  return union(
    db.select({ id: members.userId }).from(members),
    db.select({ id: rooms.ownerId }).from(rooms),
    db.select({ id: tileSets.ownerId }).from(tileSets),
  )
    .all()
    .map((row) => row.id);
}
