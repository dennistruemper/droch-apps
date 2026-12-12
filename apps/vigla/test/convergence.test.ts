import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { createAuthService } from "@repo/shared/auth";
import { createTestMailSender } from "@repo/shared/mail";
import { project, type EventDraft } from "../src/domain/index.ts";
import { createRoutes } from "../src/server/index.ts";
import { isFinallyRejected, openEventStore, type EventStore } from "../src/client/event-store.ts";
import { runSync } from "../src/client/sync-commands.ts";

const origin = "http://localhost:4000";
const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
  vi.unstubAllGlobals();
});

function database(id: string) {
  const root = mkdtempSync(join(tmpdir(), `vigla-convergence-${id}-`));
  migrateDatabase(root, id, resolve(`migrations/${id}`));
  const connection = connectDatabase(root, id);
  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });

  return connection;
}

/** The real sync route on a temporary SQLite file, and a signed-in user. */
async function server() {
  const clock = 1_800_000_000_000;
  const auth = database("auth");

  const service = createAuthService({
    db: auth.db,
    secret: "a".repeat(64),
    send: createTestMailSender(),
    testMode: true,
    now: () => clock,
  });

  const routes = createRoutes({
    db: database("vigla").db,
    origin,
    cookieName: "test",
    secureCookies: false,
    renewSession: (token) => service.renew(token),
    now: () => clock,
  });

  const email = `owner-${randomUUID()}@example.test`;
  await service.request(email);
  const { user, token } = service.verify(email, "9999", "Owner");

  const send: typeof fetch = async (_url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", origin);
    headers.set("Cookie", `test_auth=${token}`);

    return routes.request("/sync", { ...init, headers });
  };

  return { userId: user.id, send, clock };
}

/** One device: its own IndexedDB (same database name, another browser). */
async function device(userId: string): Promise<EventStore> {
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await openEventStore(userId);
  cleanup.push(() => store.close());

  return store;
}

const state = async (store: EventStore) =>
  project(
    (await store.all())
      .filter((record) => !isFinallyRejected(record))
      .map((record) => record.event),
  );

describe("two devices over the real sync route", () => {
  it("converge on the same projection after offline edits on both", async () => {
    const { userId, send, clock } = await server();
    const phone = await device(userId);
    const laptop = await device(userId);
    const at = "2027-01-15T09:00:00+01:00";

    const sync = (store: EventStore) =>
      runSync(store, { userId, signal: new AbortController().signal, send, now: () => clock });

    const definitions: EventDraft[] = [
      { type: "metric.defined", payload: { metricId: "m", name: "Push-ups" } },
      {
        type: "exercise.defined",
        payload: { exerciseId: "e", name: "Rows", equipment: [], unit: "reps" },
      },
      { type: "training.session-started", payload: { sessionId: "s" } },
      {
        type: "training.set-logged",
        payload: { setId: "set", sessionId: "s", exerciseId: "e", reps: 8 },
      },
    ];

    await phone.append(userId, definitions, clock, at);
    expect(await sync(phone)).toMatchObject({ kind: "synced", acknowledged: 4 });
    expect(await sync(laptop)).toMatchObject({ kind: "synced", pulled: 4 });

    // Both go offline and edit the same things; the laptop's clock is later.
    await phone.append(
      userId,
      [
        { type: "metric.renamed", payload: { metricId: "m", name: "Wall push-ups" } },
        { type: "training.set-corrected", payload: { setId: "set", reps: 9 } },
        {
          type: "training.set-logged",
          payload: { setId: "phone-set", sessionId: "s", exerciseId: "e", reps: 5 },
        },
      ],
      clock + 1000,
      at,
    );

    await laptop.append(
      userId,
      [
        { type: "metric.renamed", payload: { metricId: "m", name: "Knee push-ups" } },
        { type: "training.set-voided", payload: { setId: "phone-set" } },
        { type: "training.set-corrected", payload: { setId: "set", reps: 10 } },
      ],
      clock + 2000,
      at,
    );

    // The laptop syncs first, then the phone, then the laptop again.
    await sync(laptop);
    await sync(phone);
    await sync(laptop);

    const [onPhone, onLaptop] = [await state(phone), await state(laptop)];

    expect(onPhone).toEqual(onLaptop);
    expect(onPhone.metrics.get("m")?.name).toBe("Knee push-ups");
    expect(onPhone.sets.get("set")?.amount).toEqual({ kind: "reps", reps: 10 });
    // A void wins in any arrival order.
    expect(onPhone.sets.get("phone-set")?.voided).toBe(true);
    expect(await phone.pending(10)).toEqual([]);
    expect(await laptop.pending(10)).toEqual([]);
  });
});
