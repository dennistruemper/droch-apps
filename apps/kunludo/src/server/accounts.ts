import { eq, notInArray } from "drizzle-orm";
import type { connectDatabase } from "@repo/shared/database";
import { memberships, profiles } from "./schema.ts";

/** Accounts with data in Kunludo, without the people admins added by name. */
export function accountIds(db: ReturnType<typeof connectDatabase>["db"]) {
  const guests = db
    .select({ id: memberships.userId })
    .from(memberships)
    .where(eq(memberships.guest, true));

  return db
    .select({ id: profiles.id })
    .from(profiles)
    .where(notInArray(profiles.id, guests))
    .all()
    .map((row) => row.id);
}
