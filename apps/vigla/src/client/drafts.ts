import { createAppStorage } from "@repo/shared/storage";

export const draftKinds = ["session", "past-session", "test-day"] as const;

export type DraftKind = (typeof draftKinds)[number];

export const draftKey = (userId: string, kind: DraftKind) => `draft:${kind}:${userId}`;

/**
 * Unsaved input (the set being entered, a past session, a test-day attempt) kept in localStorage per
 * user, so a reload, an app switch or leaving the screen does not lose it. Each kind
 * has one slot that names the session or test day it belongs to. Stored values are
 * external data: callers validate them before use.
 */
export function draftStorage(userId: string, kind: DraftKind) {
  const key = draftKey(userId, kind);

  const storage = () => {
    try {
      return createAppStorage("vigla", localStorage);
    } catch {
      return null;
    }
  };

  return {
    read<T>(parse: (value: unknown) => T | null): T | null {
      try {
        const text = storage()?.get(key);

        return text ? parse(JSON.parse(text)) : null;
      } catch {
        return null;
      }
    },
    /** null removes the draft. */
    write(value: unknown) {
      try {
        if (value === null) storage()?.remove(key);
        else storage()?.set(key, JSON.stringify(value));
      } catch {
        // Without storage, drafts only live while the screen is open.
      }
    },
  };
}
