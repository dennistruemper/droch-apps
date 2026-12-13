import { describe, expect, it, vi } from "vitest";
import { announceSignOut, lastSignOut, onSignOutElsewhere, signOutKey } from "./sign-out.ts";

const memory = () => {
  const entries = new Map<string, string>();

  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
  };
};

type Listener = (event: { key: string | null; newValue: string | null }) => void;

describe("sign-out across apps on one origin", () => {
  it("records when this browser last signed out", () => {
    const storage = memory();
    expect(lastSignOut(storage)).toBeNull();

    announceSignOut(storage, 1_800_000_000_000);
    expect(lastSignOut(storage)).toBe(1_800_000_000_000);

    storage.setItem(signOutKey, "not a time");
    expect(lastSignOut(storage)).toBeNull();
    // Missing or blocked storage is not an error.
    expect(() => announceSignOut(null)).not.toThrow();
    expect(lastSignOut(null)).toBeNull();
  });

  it("hears only the sign-out key from other tabs, until stopped", () => {
    const listeners = new Set<Listener>();

    const target = {
      addEventListener: (_type: "storage", listener: Listener) => void listeners.add(listener),
      removeEventListener: (_type: "storage", listener: Listener) =>
        void listeners.delete(listener),
    };

    const send = (key: string | null, newValue: string | null) => {
      for (const listener of listeners) listener({ key, newValue });
    };

    const signedOut = vi.fn<() => void>();
    const stop = onSignOutElsewhere(target, signedOut);

    send("droch:vigla:theme", "1");
    // `localStorage.clear()` in another tab sends a null key.
    send(null, null);
    send(signOutKey, "1800000000000");
    expect(signedOut).toHaveBeenCalledOnce();

    stop();
    send(signOutKey, "1800000000001");
    expect(signedOut).toHaveBeenCalledOnce();
  });
});
