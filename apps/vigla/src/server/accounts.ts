import type { connectDatabase } from "@repo/shared/database";
import { events } from "./schema.ts";

/** Accounts that synced at least one event; every setting is an event too. */
export function accountIds(db: ReturnType<typeof connectDatabase>["db"]) {
  return db
    .selectDistinct({ id: events.actorId })
    .from(events)
    .all()
    .map((row) => row.id);
}
