import { createAppStorage } from "@repo/shared/storage";
import { databaseName } from "./event-store.ts";
import { draftKey, draftKinds } from "./drafts.ts";

/** Refused events the user dismissed, per user. */
export const refusedSeenKey = (userId: string) => `refused-seen:${userId}`;

/**
 * Remove what this device keeps for one user: the IndexedDB log (with its conflict
 * archive and device ID), unsaved drafts and dismissed warnings. Theme settings are
 * not personal data and stay. Open connections close on `versionchange`, so other tabs
 * do not block the deletion.
 */
export async function removeDeviceData(
  userId: string,
  effects: { indexedDB: IDBFactory; storage: Storage | null },
) {
  await new Promise<void>((resolve, reject) => {
    const request = effects.indexedDB.deleteDatabase(databaseName(userId));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not remove the log."));
  });

  try {
    if (!effects.storage) return;
    const app = createAppStorage("vigla", effects.storage);

    for (const kind of draftKinds) app.remove(draftKey(userId, kind));
    app.remove(refusedSeenKey(userId));
  } catch {
    // Blocked storage holds nothing to remove.
  }
}
