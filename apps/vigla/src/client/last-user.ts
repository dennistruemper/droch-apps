import * as v from "valibot";
import { lastSignOut } from "@repo/shared/account";
import { createAppStorage } from "@repo/shared/storage";
import { userSchema, type User } from "@repo/shared/contracts/auth";
import { integerSchema } from "@repo/shared/validation";

const key = "last-user";

/** Earlier builds stored only the user; they count as remembered before any sign-out. */
const rememberedSchema = v.union([
  v.strictObject({ user: userSchema, at: v.pipe(integerSchema, v.minValue(0)) }),
  v.pipe(
    userSchema,
    v.transform((user) => ({ user, at: 0 })),
  ),
]);

/**
 * The last signed-in user lets an installed app open offline. A sign-out in any app
 * on this origin after it was remembered forgets it.
 */
export function readLastUser(storage: Storage): User | null {
  try {
    const app = createAppStorage("vigla", storage);
    const text = app.get(key);
    const parsed = v.safeParse(rememberedSchema, text ? JSON.parse(text) : null);

    if (!parsed.success) return null;

    const signedOut = lastSignOut(storage);

    if (signedOut !== null && signedOut >= parsed.output.at) {
      app.remove(key);

      return null;
    }

    return parsed.output.user;
  } catch {
    return null;
  }
}

/** null forgets the user. */
export function writeLastUser(storage: Storage, user: User | null, now: number) {
  try {
    const app = createAppStorage("vigla", storage);

    if (user) app.set(key, JSON.stringify({ user, at: now }));
    else app.remove(key);
  } catch {
    // Without storage the app still works online.
  }
}
