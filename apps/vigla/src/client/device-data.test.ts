import { afterEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { announceSignOut } from "@repo/shared/account";
import { createAppStorage } from "@repo/shared/storage";
import { openEventStore } from "./event-store.ts";
import { removeDeviceData } from "./device-data.ts";
import { draftKey } from "./drafts.ts";
import { readLastUser, writeLastUser } from "./last-user.ts";

function memoryStorage(): Storage {
  const entries = new Map<string, string>();

  return {
    get length() {
      return entries.size;
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
    clear: () => entries.clear(),
  };
}

const user = { id: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11", name: "Vera" };
const other = "0f8fe4a6-58a4-4ac1-9d2e-1f9b0c7e5a10";
const now = 1_800_000_000_000;

afterEach(() => vi.unstubAllGlobals());

describe("the cached offline identity", () => {
  it("is forgotten after a sign-out in any app, but not before one", () => {
    const storage = memoryStorage();
    writeLastUser(storage, user, now);
    announceSignOut(storage, now - 1);
    expect(readLastUser(storage)).toEqual(user);

    announceSignOut(storage, now + 1);
    expect(readLastUser(storage)).toBeNull();
    // Forgetting also removes it, so a later sign-in starts clean.
    expect(createAppStorage("vigla", storage).get("last-user")).toBeNull();

    writeLastUser(storage, user, now + 2);
    expect(readLastUser(storage)).toEqual(user);
  });

  it("reads the earlier format as remembered before any sign-out", () => {
    const storage = memoryStorage();
    createAppStorage("vigla", storage).set("last-user", JSON.stringify(user));
    expect(readLastUser(storage)).toEqual(user);

    announceSignOut(storage, now);
    expect(readLastUser(storage)).toBeNull();

    createAppStorage("vigla", storage).set("last-user", "{not json");
    expect(readLastUser(storage)).toBeNull();
  });
});

describe("removing this device's data", () => {
  it("deletes the user's log, drafts and dismissed warnings, nothing else", async () => {
    const indexedDB = new IDBFactory();
    vi.stubGlobal("indexedDB", indexedDB);
    const storage = memoryStorage();
    const app = createAppStorage("vigla", storage);

    const store = await openEventStore(user.id);

    await store.append(
      user.id,
      [{ type: "metric.defined", payload: { metricId: "m", name: "Push-ups" } }],
      now,
      "2027-01-15T09:00:00+01:00",
    );

    app.set(draftKey(user.id, "session"), "{}");
    app.set(draftKey(user.id, "test-day"), "{}");
    app.set(`refused-seen:${user.id}`, "[]");
    app.set(draftKey(other, "session"), "{}");
    app.set("theme", "paper");

    // The open connection closes on `versionchange` instead of blocking the deletion.
    await removeDeviceData(user.id, { indexedDB, storage });

    const reopened = await openEventStore(user.id);
    expect(await reopened.all()).toEqual([]);
    reopened.close();
    store.close();

    expect(
      Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? "").toSorted(
        (a, b) => a.localeCompare(b),
      ),
    ).toEqual([`droch:vigla:${draftKey(other, "session")}`, "droch:vigla:theme"]);
  });
});
