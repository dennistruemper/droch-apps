/**
 * Apps on this origin share one session cookie. A sign-out in one app is noted in
 * localStorage so offline-capable apps can drop their cached identity: open tabs hear
 * it as a `storage` event, apps opened later compare it with when they cached the user.
 */
export const signOutKey = "droch:auth:signed-out";

type Store = Pick<Storage, "getItem" | "setItem">;

/** The browser's localStorage, or null where it is missing or blocked. */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Record a successful sign-out for the other apps on this origin. */
export function announceSignOut(storage: Store | null = browserStorage(), now = Date.now()) {
  try {
    storage?.setItem(signOutKey, String(now));
  } catch {
    // Without storage, other apps learn of the sign-out from their next session check.
  }
}

/** When this browser last signed out in any app, in epoch milliseconds. */
export function lastSignOut(storage: Store | null = browserStorage()): number | null {
  try {
    const value = Number(storage?.getItem(signOutKey));

    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

type StorageChange = Pick<StorageEvent, "key" | "newValue">;

type StorageEvents = {
  addEventListener(type: "storage", listener: (event: StorageChange) => void): void;
  removeEventListener(type: "storage", listener: (event: StorageChange) => void): void;
};

/** Call `signedOut` when another tab of this origin announces a sign-out. */
export function onSignOutElsewhere(target: StorageEvents, signedOut: () => void) {
  const listener = (event: StorageChange) => {
    if (event.key === signOutKey && event.newValue) signedOut();
  };

  target.addEventListener("storage", listener);

  return () => target.removeEventListener("storage", listener);
}
