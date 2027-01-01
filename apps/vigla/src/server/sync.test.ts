import * as v from "valibot";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { createAuthService, sessionLifetime } from "@repo/shared/auth";
import { createTestMailSender } from "@repo/shared/mail";
import { formatHlc, stampEvents, type EventDraft } from "../domain/index.ts";
import { syncLimits, syncResponseSchema } from "../contracts/index.ts";
import { goldenEnvelopes, goldenPayloads } from "../domain/fixtures/index.ts";
import { accountIds, createRoutes } from "./index.ts";
import { createEventStore } from "./store.ts";
import { events, serverLog } from "./schema.ts";

const origin = "http://localhost:4000";
const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function database(id: string) {
  const root = mkdtempSync(join(tmpdir(), `vigla-${id}-`));
  migrateDatabase(root, id, resolve(`migrations/${id}`));
  const connection = connectDatabase(root, id);
  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });

  return connection;
}

type Limits = Pick<
  NonNullable<Parameters<typeof createRoutes>[0]>,
  "eventsPerUser" | "requestsPerMinute"
>;

function fixture(limits: Limits = {}) {
  const vigla = database("vigla");
  const auth = database("auth");
  let clock = 1_800_000_000_000;

  const service = createAuthService({
    db: auth.db,
    secret: "a".repeat(64),
    send: createTestMailSender(),
    testMode: true,
    now: () => clock,
  });

  const routesFor = (db: typeof vigla.db) =>
    createRoutes({
      db,
      origin,
      cookieName: "test",
      secureCookies: false,
      renewSession: (token) => service.renew(token),
      now: () => clock,
      ...limits,
    });

  let routes = routesFor(vigla.db);

  async function signIn(name: string) {
    const email = `${name}-${randomUUID()}@example.test`;
    await service.request(email);

    return service.verify(email, "9999", name);
  }

  let writes = 0;

  function events(actorId: string, drafts: EventDraft[], deviceId = "phone001") {
    writes++;

    return stampEvents(
      {
        state: { wall: 0, counter: 0 },
        deviceId,
        now: clock + writes * 10,
        occurredAt: "2026-12-06T10:00:00+01:00",
      },
      actorId,
      drafts,
    ).events;
  }

  async function sync(token: string | null, body: unknown, headers: Record<string, string> = {}) {
    return routes.request("/sync", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(token ? { Cookie: `test_auth=${token}` } : {}),
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  type Account = Awaited<ReturnType<typeof signIn>>;

  async function syncOk(
    account: Account,
    cursor: number,
    push: unknown[],
    recoverConflicts?: true,
  ) {
    const response = await sync(account.token, {
      expectedUserId: account.user.id,
      cursor,
      push,
      build: "test",
      recoverConflicts,
    });

    expect(response.status).toBe(200);

    return v.parse(syncResponseSchema, await response.json());
  }

  return {
    vigla,
    signIn,
    events,
    sync,
    syncOk,
    advance: (amount: number) => {
      clock += amount;
    },
    now: () => clock,
    /** Serve from another Vigla file, as after a restart on a restored copy. */
    restart: (db: typeof vigla.db) => {
      routes = routesFor(db);
    },
  };
}

const goal = (goalId: string): EventDraft => ({ type: "goal.voided", payload: { goalId } });

describe("Vigla sync endpoint", () => {
  it("acknowledges pushes idempotently and returns the user's own events", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const pushed = f.events(alice.user.id, [goal("a"), goal("b")]);

    const first = await f.syncOk(alice, 0, pushed);
    expect(first.acknowledged).toEqual([
      { id: pushed[0]!.id, serverSeq: 1 },
      { id: pushed[1]!.id, serverSeq: 2 },
    ]);
    expect(first.events).toEqual(pushed.map((event, index) => ({ event, serverSeq: index + 1 })));
    expect(first).toMatchObject({ cursor: 2, hasMore: false, rejected: [] });
    expect(accountIds(f.vigla.db)).toEqual([alice.user.id]);

    // A retry after a lost response stores nothing twice.
    const retry = await f.syncOk(alice, 2, [...pushed].reverse());
    expect(retry.acknowledged).toEqual([
      { id: pushed[1]!.id, serverSeq: 2 },
      { id: pushed[0]!.id, serverSeq: 1 },
    ]);
    expect(retry.events).toEqual([]);
    expect((await f.syncOk(alice, 0, [])).events).toHaveLength(2);
  });

  it("rejects a different event under an existing id and keeps the stored one", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const [original] = f.events(alice.user.id, [goal("a")]);
    await f.syncOk(alice, 0, [original]);

    const forged = { ...original!, payload: { goalId: "changed" } };
    const result = await f.syncOk(alice, 0, [forged]);
    expect(result.rejected).toEqual([{ id: original!.id, reason: "id-conflict" }]);
    expect(result.events.map((stored) => stored.event)).toEqual([original]);
    expect(result).not.toHaveProperty("conflicts");

    // A device can recover the accepted event even after paging past its sequence.
    const recovered = await f.syncOk(alice, 1, [forged], true);
    expect(recovered).toMatchObject({
      cursor: 1,
      events: [],
      conflicts: [{ event: original, serverSeq: 1 }],
      rejected: [{ id: original!.id, reason: "id-conflict" }],
    });
  });

  it("classifies foreign, unknown, newer, malformed and oversized events per event", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");

    const [own, foreign, unknown, newer, invalid] = [
      ...f.events(alice.user.id, [goal("own")]),
      ...f.events(bob.user.id, [goal("foreign")]),
      ...f.events(alice.user.id, [goal("unknown")]),
      ...f.events(alice.user.id, [goal("newer")]),
      ...f.events(alice.user.id, [goal("invalid")]),
    ];

    const large = f.events(alice.user.id, [
      { type: "training.session-finished", payload: { sessionId: "s", notes: "x".repeat(1000) } },
    ])[0]!;

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await f.syncOk(alice, 0, [
      own,
      foreign,
      { ...unknown!, type: "test.heart-rate-recorded" },
      { ...newer!, version: 2 },
      { ...invalid!, payload: { goalId: "" } },
      { ...large, payload: { sessionId: "s", notes: "x".repeat(9000) } },
      { id: "nonsense" },
    ]);

    expect(result.acknowledged.map((ack) => ack.id)).toEqual([own!.id]);
    expect(result.rejected).toEqual([
      { id: foreign!.id, reason: "actor-mismatch" },
      { id: unknown!.id, reason: "unknown-type" },
      { id: newer!.id, reason: "unknown-type" },
      { id: invalid!.id, reason: "invalid" },
      { id: large.id, reason: "too-large" },
      { id: "nonsense", reason: "invalid" },
    ]);
    // The log names the client build that sent the refused events.
    expect(warn).toHaveBeenCalledWith("Vigla refused pushed events", {
      build: "test",
      reasons: { "actor-mismatch": 1, "unknown-type": 2, invalid: 2, "too-large": 1 },
    });
    warn.mockRestore();
  });

  it("accepts every golden stored event as a push from an old offline queue", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");

    const golden = goldenPayloads.map((example, index) => ({
      id: formatHlc(1_800_000_000_000 + index, 0, "golden01"),
      type: example.type,
      version: example.version,
      actorId: alice.user.id,
      occurredAt: "2027-01-15T09:00:00+01:00",
      payload: example.payload,
    }));

    const envelopes = goldenEnvelopes.map(({ envelope }) => ({
      ...envelope,
      actorId: alice.user.id,
    }));

    const pushed = [...golden, ...envelopes];
    let cursor = 0;

    for (let start = 0; start < pushed.length; start += syncLimits.pushEvents) {
      const result = await f.syncOk(
        alice,
        cursor,
        pushed.slice(start, start + syncLimits.pushEvents),
      );

      expect(result.rejected).toEqual([]);
      cursor = result.cursor;
    }

    const pulled = await f.syncOk(alice, 0, []);
    expect(pulled.events.map((stored) => stored.event)).toEqual(pushed);
  });

  it("skips and logs a stored row that no longer parses instead of failing the sync", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const [before, after] = f.events(alice.user.id, [goal("before"), goal("after")]);
    await f.syncOk(alice, 0, [before]);

    f.vigla.db
      .insert(events)
      .values({
        id: "1800000000000:0000:brokenrow",
        actorId: alice.user.id,
        type: "goal.voided",
        version: 1,
        occurredAt: "not a time",
        payload: "{",
        digest: "x",
        receivedAt: 0,
      })
      .run();
    await f.syncOk(alice, 2, [after]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const pulled = await f.syncOk(alice, 0, []);
    expect(pulled.events.map((stored) => stored.event)).toEqual([before, after]);
    expect(pulled.cursor).toBe(3);
    expect(warn).toHaveBeenCalledWith("Vigla skipped a stored event that no longer parses", {
      build: "test",
      serverSeq: 2,
      type: "goal.voided",
      version: 1,
    });
    warn.mockRestore();
  });

  it("pages pulls by server sequence and isolates users", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");

    for (let batch = 0; batch < 6; batch++)
      await f.syncOk(
        alice,
        0,
        f.events(
          alice.user.id,
          Array.from({ length: 200 }, (_, index) => goal(`g${batch}-${index}`)),
          `device${batch}aa`,
        ),
      );

    const bobsEvent = f.events(bob.user.id, [goal("bob")]);
    await f.syncOk(bob, 0, bobsEvent);

    let cursor = 0;
    const pages: { size: number; hasMore: boolean }[] = [];
    const seen = new Set<string>();

    for (let more = true; more;) {
      const page = await f.syncOk(alice, cursor, []);
      pages.push({ size: page.events.length, hasMore: page.hasMore });

      for (const stored of page.events) {
        expect(stored.serverSeq).toBeGreaterThan(cursor);
        seen.add(stored.event.id);
      }

      cursor = page.cursor;
      more = page.hasMore;
    }

    expect(pages).toEqual([
      { size: 500, hasMore: true },
      { size: 500, hasMore: true },
      { size: 200, hasMore: false },
    ]);
    expect(seen.size).toBe(1200);
    expect(seen.has(bobsEvent[0]!.id)).toBe(false);
    expect((await f.syncOk(bob, 0, [])).events.map((stored) => stored.event)).toEqual(bobsEvent);

    // Bob cannot claim or overwrite one of Alice's identities.
    const stolen = { ...bobsEvent[0]!, id: formatHlc(1, 0, "device0aa") };
    const [aliceFirst] = (await f.syncOk(alice, 0, [])).events;
    const clash = await f.syncOk(bob, 0, [{ ...stolen, id: aliceFirst!.event.id }], true);
    expect(clash.rejected).toEqual([{ id: aliceFirst!.event.id, reason: "id-conflict" }]);
    expect(clash).not.toHaveProperty("conflicts");
    expect(clash.events.map((stored) => stored.event)).toEqual(bobsEvent);
  });

  it("answers 409 without pushing or pulling when the session belongs to another user", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");
    await f.syncOk(bob, 0, f.events(bob.user.id, [goal("bob")]));

    // Alice's tab syncs after Bob signed in elsewhere on this browser.
    const response = await f.sync(bob.token, {
      expectedUserId: alice.user.id,
      cursor: 0,
      push: f.events(alice.user.id, [goal("alice")]),
      build: "test",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("events");
    expect((await f.syncOk(alice, 0, [])).events).toEqual([]);
    expect((await f.syncOk(bob, 0, [])).events).toHaveLength(1);
  });

  it("measures the per-event limit in UTF-8 bytes", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");

    const [event] = f.events(alice.user.id, [
      { type: "training.session-finished", payload: { sessionId: "s" } },
    ]);

    // 3000 characters but 9000 bytes: too large, although the UTF-16 length fits.
    const result = await f.syncOk(alice, 0, [
      { ...event!, payload: { sessionId: "s", notes: "€".repeat(3000) } },
    ]);

    expect(result.rejected).toEqual([{ id: event!.id, reason: "too-large" }]);
  });

  it("identifies its log so devices notice a reset server file", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const first = await f.syncOk(alice, 0, []);
    expect(first.logId).toMatch(/^[0-9a-f]{32}$/);
    expect((await f.syncOk(alice, 0, [])).logId).toBe(first.logId);

    const fresh = createEventStore(database("vigla").db);
    expect(fresh.logId()).toMatch(/^[0-9a-f]{32}$/);
    expect(fresh.logId()).not.toBe(first.logId);
  });

  it("tells a device to start over after a restore from an older copy of the same file", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");

    const [one, two, three, four] = f.events(alice.user.id, [
      goal("1"),
      goal("2"),
      goal("3"),
      goal("4"),
    ]);

    const before = await f.syncOk(alice, 0, [one, two]);
    const backup = mkdtempSync(join(tmpdir(), "vigla-backup-"));
    f.vigla.db.run(sql.raw(`VACUUM INTO '${join(backup, "vigla.sqlite")}'`));
    const after = await f.syncOk(alice, before.cursor, [three, four]);
    expect(after.cursor).toBe(4);

    // The server restarts on the backup; Bob syncs first and takes sequence 3.
    const restored = connectDatabase(backup, "vigla");
    cleanup.push(() => {
      restored.close();
      rmSync(backup, { recursive: true, force: true });
    });
    f.restart(restored.db);
    await f.syncOk(bob, 0, f.events(bob.user.id, [goal("bob")]));

    // The device's cursor names its fourth event, which the restored file lacks.
    const response = await f.sync(alice.token, {
      expectedUserId: alice.user.id,
      cursor: after.cursor,
      cursorId: four!.id,
      push: [],
      build: "test",
    });

    const reset = v.parse(syncResponseSchema, await response.json());
    expect(reset).toMatchObject({ logId: before.logId, resetCursor: true, cursor: 0, events: [] });

    // Starting over re-sends everything; the server deduplicates what it kept.
    const again = await f.syncOk(alice, 0, [one, two, three, four]);
    expect(again.acknowledged.map((ack) => ack.serverSeq)).toEqual([1, 2, 4, 5]);
    expect(again.events.map((stored) => stored.event)).toEqual([one, two, three, four]);

    // A device whose cursor the restored file still has continues normally.
    const kept = await f.sync(alice.token, {
      expectedUserId: alice.user.id,
      cursor: 2,
      cursorId: two!.id,
      push: [],
      build: "test",
    });

    expect(v.parse(syncResponseSchema, await kept.json())).not.toHaveProperty("resetCursor");
  });

  it("holds back events more than a day ahead of server time", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const day = 24 * 60 * 60 * 1000;

    const at = (wall: number, goalId: string) => ({
      ...f.events(alice.user.id, [goal(goalId)])[0]!,
      id: formatHlc(wall, 0, "wrongclk"),
    });

    const ahead = at(f.now() + day + 1, "ahead");
    const edge = at(f.now() + day, "edge");
    const result = await f.syncOk(alice, 0, [ahead, edge]);

    expect(result.rejected).toEqual([{ id: ahead.id, reason: "clock-ahead" }]);
    expect(result.acknowledged).toEqual([{ id: edge.id, serverSeq: 1 }]);

    // Once that time is reached, the same event is accepted.
    f.advance(2);
    expect((await f.syncOk(alice, 1, [ahead])).acknowledged).toEqual([
      { id: ahead.id, serverSeq: 2 },
    ]);
  });

  it("caps stored events per user and keeps the rest pending as quota", async () => {
    const f = fixture({ eventsPerUser: 2 });
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");
    const pushed = f.events(alice.user.id, [goal("a"), goal("b"), goal("c")]);

    const result = await f.syncOk(alice, 0, pushed);
    expect(result.acknowledged.map((ack) => ack.id)).toEqual([pushed[0]!.id, pushed[1]!.id]);
    expect(result.rejected).toEqual([{ id: pushed[2]!.id, reason: "quota" }]);

    // Retries of stored events are still acknowledged; other users are unaffected.
    expect((await f.syncOk(alice, 2, pushed)).acknowledged).toHaveLength(2);
    expect((await f.syncOk(bob, 0, f.events(bob.user.id, [goal("b")]))).rejected).toEqual([]);
  });

  it("limits sync requests per user and minute with Retry-After", async () => {
    const f = fixture({ requestsPerMinute: 2 });
    const alice = await f.signIn("alice");
    const bob = await f.signIn("bob");
    await f.syncOk(alice, 0, []);
    f.advance(20_000);
    await f.syncOk(alice, 0, []);

    const limited = await f.sync(alice.token, {
      expectedUserId: alice.user.id,
      cursor: 0,
      push: [],
      build: "test",
    });

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("40");
    await f.syncOk(bob, 0, []);

    f.advance(40_000);
    await f.syncOk(alice, 0, []);
  });

  it("creates a new log ID on the next request after the row was deleted", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const first = await f.syncOk(alice, 0, []);

    // A new or reset file: every device must push again.
    f.vigla.db.delete(serverLog).run();
    const second = await f.syncOk(alice, 0, []);
    expect(second.logId).toMatch(/^[0-9a-f]{32}$/);
    expect(second.logId).not.toBe(first.logId);
    expect((await f.syncOk(alice, 0, [])).logId).toBe(second.logId);
  });

  it("agrees on one new log ID when two connections recreate it at once", () => {
    const root = mkdtempSync(join(tmpdir(), "vigla-log-"));
    migrateDatabase(root, "vigla", resolve("migrations/vigla"));
    const one = connectDatabase(root, "vigla");
    const two = connectDatabase(root, "vigla");
    cleanup.push(() => {
      one.close();
      two.close();
      rmSync(root, { recursive: true, force: true });
    });
    one.db.delete(serverLog).run();

    const other = createEventStore(two.db, { newLogId: () => "b".repeat(32) });

    // The other connection inserts between this store's read and its insert.
    const racing = createEventStore(one.db, {
      newLogId: () => {
        expect(other.logId()).toBe("b".repeat(32));

        return "a".repeat(32);
      },
    });

    expect(racing.logId()).toBe("b".repeat(32));
    expect(other.logId()).toBe("b".repeat(32));
  });

  it("guards authentication, origin, size, request shape and readiness", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const body = { expectedUserId: alice.user.id, cursor: 0, push: [], build: "test" };
    expect((await f.sync(null, body)).status).toBe(401);
    expect((await f.sync("f".repeat(64), body)).status).toBe(401);
    expect((await f.sync(alice.token, body, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await f.sync(alice.token, "x".repeat(600 * 1024))).status).toBe(413);
    expect((await f.sync(alice.token, { ...body, cursor: -1 })).status).toBe(400);
    expect((await f.sync(alice.token, "{not json")).status).toBe(400);
    expect(
      (await f.sync(alice.token, { ...body, push: Array.from({ length: 201 }, () => ({})) }))
        .status,
    ).toBe(400);

    const notReady = createRoutes({
      db: f.vigla.db,
      origin,
      cookieName: "test",
      secureCookies: false,
      ready: () => false,
      resolveUser: () => alice.user,
    });

    const response = await notReady.request("/sync", {
      method: "POST",
      headers: { Origin: origin },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("renews the shared session cookie only past half its lifetime", async () => {
    const f = fixture();
    const alice = await f.signIn("alice");
    const body = { expectedUserId: alice.user.id, cursor: 0, push: [], build: "test" };
    const fresh = await f.sync(alice.token, body);
    expect(fresh.headers.get("set-cookie")).toBeNull();

    f.advance(sessionLifetime / 2 + 1000);
    const renewed = await f.sync(alice.token, body);
    expect(renewed.status).toBe(200);
    expect(renewed.headers.get("set-cookie")).toMatch(
      new RegExp(
        `^test_auth=${alice.token}; Max-Age=${sessionLifetime / 1000}; Path=/api; HttpOnly; SameSite=Lax`,
      ),
    );

    // The renewed session outlives the original 30 days; an expired one is never revived.
    f.advance(sessionLifetime / 2 + 1000);
    expect((await f.sync(alice.token, body)).status).toBe(200);
    f.advance(sessionLifetime + 1);
    expect((await f.sync(alice.token, body)).status).toBe(401);
  });
});

describe("Vigla event table", () => {
  it("aborts updates and still allows erasure without reusing sequence numbers", () => {
    const vigla = database("vigla");
    const store = createEventStore(vigla.db, { now: () => 1 });
    const actor = randomUUID();

    const [event] = stampEvents(
      {
        state: { wall: 0, counter: 0 },
        deviceId: "phone001",
        now: 5,
        occurredAt: "2026-12-06T10:00:00Z",
      },
      actor,
      [goal("a")],
    ).events;

    expect(store.push(actor, [event]).acknowledged).toEqual([{ id: event!.id, serverSeq: 1 }]);
    expect(() =>
      vigla.db.$client.prepare("UPDATE events SET payload = '{}' WHERE server_seq = 1").run(),
    ).toThrow(/immutable/);
    expect(store.erase(actor)).toBe(1);
    expect(store.push(actor, [event]).acknowledged).toEqual([{ id: event!.id, serverSeq: 2 }]);
  });
});
