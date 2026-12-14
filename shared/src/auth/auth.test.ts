import { afterEach, describe, expect, it } from "vitest";
import * as v from "valibot";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connectDatabase, migrateDatabase } from "../database/index.ts";
import { createTestMailSender } from "../mail/index.ts";
import {
  createAuthService,
  createAuthRoutes,
  sessionLifetime,
  testAccountDomain,
} from "./index.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "vortoj-auth-"));
  migrateDatabase(root, "auth", resolve("migrations/auth"));
  const connection = connectDatabase(root, "auth");
  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });
  let clock = 1000000;
  const sent: { to: string; text: string }[] = [];

  const options = {
    db: connection.db,
    secret: "a".repeat(64),
    send: async (mail: { to: string; text: string }) => {
      sent.push(mail);
    },
    now: () => clock,
    generateCode: () => "012345",
  };

  return {
    connection,
    sent,
    options,
    service: createAuthService(options),
    advance: (amount: number) => {
      clock += amount;
    },
  };
}

describe("email-code accounts", () => {
  it("stores code/session digests, consumes a code once, reuses users and revokes sessions", async () => {
    const f = fixture();
    await f.service.request("alice@example.test");
    expect(f.sent[0]?.text).toContain("012345");

    const row = v.parse(
      v.object({ digest: v.string() }),
      f.connection.db.$client.prepare("SELECT digest FROM codes").get(),
    );

    expect(row.digest).not.toBe("012345");
    const first = f.service.verify("alice@example.test", "012345", "Alice");
    expect(f.service.lookup(first.token)).toEqual(first.user);
    expect(f.service.deliveryAddress(first.user.id)).toBe("alice@example.test");
    expect(f.service.deliveryAddress("missing")).toBeNull();

    const stored = v.parse(
      v.object({ digest: v.string() }),
      f.connection.db.$client.prepare("SELECT digest FROM sessions").get(),
    );

    expect(stored.digest).not.toBe(first.token);
    expect(() => f.service.verify("alice@example.test", "012345", "Alice")).toThrow(/already used/);
    f.advance(60001);
    await f.service.request("alice@example.test");
    const next = f.service.verify("alice@example.test", "012345", "Different name");
    expect(next.user).toEqual(first.user);
    f.service.logout(first.token);
    expect(f.service.lookup(first.token)).toBeNull();
    expect(f.service.lookup(next.token)).toEqual(first.user);
    expect(f.service.lookup("b".repeat(64))).toBeNull();
  });
  it("commits wrong attempts and locks the code after five failures", async () => {
    const f = fixture();
    await f.service.request("a@example.test");

    for (let i = 0; i < 5; i++)
      expect(() => f.service.verify("a@example.test", "999999", "A")).toThrow(/code/i);
    expect(() => f.service.verify("a@example.test", "012345", "A")).toThrow(/code/i);
    expect(f.connection.db.$client.prepare("SELECT attempts FROM codes").get()).toEqual({
      attempts: 5,
    });
  });
  it("expires codes and sessions using the injected clock", async () => {
    const f = fixture();
    await f.service.request("a@example.test");
    f.advance(600000);
    expect(() => f.service.verify("a@example.test", "012345", "A")).toThrow(/code/i);
    await f.service.request("a@example.test");
    const signed = f.service.verify("a@example.test", "012345", "A");
    f.advance(sessionLifetime);
    expect(f.service.lookup(signed.token)).toBeNull();
  });
  it("renews only sessions past half their lifetime and never revives expired ones", async () => {
    const f = fixture();
    await f.service.request("a@example.test");
    const signed = f.service.verify("a@example.test", "012345", "A");

    const expiry = () =>
      v.parse(
        v.object({ expires_at: v.number() }),
        f.connection.db.$client.prepare("SELECT expires_at FROM sessions").get(),
      ).expires_at;

    const issued = expiry();

    f.advance(sessionLifetime / 2 - 1);
    expect(f.service.renew(signed.token)).toEqual({ user: signed.user, renewed: false });
    expect(expiry()).toBe(issued);

    f.advance(2);
    expect(f.service.renew(signed.token)).toEqual({ user: signed.user, renewed: true });
    expect(expiry()).toBe(issued + sessionLifetime / 2 + 1);

    // Plain lookups used by the other apps keep the fixed expiry.
    f.advance(sessionLifetime / 2 + 10);
    expect(f.service.lookup(signed.token)).toEqual(signed.user);
    expect(expiry()).toBe(issued + sessionLifetime / 2 + 1);

    f.advance(sessionLifetime);
    expect(f.service.renew(signed.token)).toBeNull();
    expect(f.service.lookup(signed.token)).toBeNull();
    expect(expiry()).toBe(issued + sessionLifetime / 2 + 1);
    expect(f.service.renew("b".repeat(64))).toBeNull();
    expect(f.service.renew("not-a-token")).toBeNull();
  });
  it("limits resends and hourly requests even after code consumption", async () => {
    const f = fixture();
    await f.service.request("a@example.test");
    await expect(f.service.request("a@example.test")).rejects.toThrow(/wait/);

    for (let i = 0; i < 4; i++) {
      f.advance(60001);
      await f.service.request("a@example.test");
      f.service.verify("a@example.test", "012345", "A");
    }

    f.advance(60001);
    await expect(f.service.request("a@example.test")).rejects.toThrow(/five/);
  });
  it("limits requests across addresses and recovers from mail failure", async () => {
    const f = fixture();

    for (let i = 0; i < 30; i++) await f.service.request(`a${i}@example.test`);
    await expect(f.service.request("extra@example.test")).rejects.toThrow(/busy/);
    f.advance(60001);

    const broken = createAuthService({
      ...f.options,
      send: async () => {
        throw new Error("provider detail");
      },
    });

    await expect(broken.request("broken@example.test")).rejects.toThrow("Could not send");
    expect(() => broken.verify("broken@example.test", "012345", "Broken")).toThrow(/code/i);
    await expect(f.service.request("broken@example.test")).rejects.toThrow(/wait/);
    f.advance(60001);
    await f.service.request("broken@example.test");
  });
  it("does not throttle local mode, which sends no mail and uses a fixed code", async () => {
    const f = fixture();
    const local = createAuthService({ ...f.options, testMode: true, mailDelivery: false });

    for (let i = 0; i < 40; i++) await local.request(`local${i}@example.test`);

    for (let i = 0; i < 6; i++) await local.request("again@example.test");
    expect(local.verify("again@example.test", "9999", "Again").user.name).toBe("Again");

    // Preview test mode delivers mail, so its throttles stay.
    f.advance(60001);
    const preview = createAuthService({ ...f.options, testMode: true, mailDelivery: true });
    await preview.request("preview@example.test");
    await expect(preview.request("preview@example.test")).rejects.toThrow(/wait/);
  });
  it("retains per-address and global throttles when every delivery fails", async () => {
    const f = fixture();
    let calls = 0;

    const broken = createAuthService({
      ...f.options,
      send: async () => {
        calls++;
        throw new Error("Offline");
      },
    });

    await expect(broken.request("one@example.test")).rejects.toThrow(/Could not send/);

    for (let i = 0; i < 40; i++)
      await expect(broken.request("one@example.test")).rejects.toThrow(/wait/);
    expect(calls).toBe(1);

    for (let i = 1; i < 30; i++)
      await expect(broken.request(`other${i}@example.test`)).rejects.toThrow(/Could not send/);
    await expect(broken.request("overflow@example.test")).rejects.toThrow(/busy/);

    for (let i = 1; i < 5; i++) {
      f.advance(60001);
      await expect(broken.request("one@example.test")).rejects.toThrow(/Could not send/);
    }

    f.advance(60001);
    await expect(broken.request("one@example.test")).rejects.toThrow(/five/);
    f.advance(3600000);
    await expect(broken.request("one@example.test")).rejects.toThrow(/Could not send/);
  });
  it("does not invalidate a newer fixed code when an older delivery fails late", async () => {
    const f = fixture();
    let fail: (error: Error) => void = () => {};
    let calls = 0;

    const service = createAuthService({
      ...f.options,
      testMode: true,
      send: async () => {
        if (++calls === 1)
          await new Promise<void>((_, reject) => {
            fail = reject;
          });
      },
    });

    const older = service.request("test@example.test").catch((cause: unknown) => cause);
    f.advance(60001);
    await service.request("test@example.test");
    fail(new Error("Late failure"));
    await expect(older).resolves.toMatchObject({
      message: expect.stringContaining("Could not send"),
    });
    expect(service.verify("test@example.test", "9999", "Test").user.name).toBe("Test");
  });
  it("enforces origins, cookie flags, expiry and avoids exposing emails", async () => {
    const f = fixture(),
      origin = "https://apps.example.test";

    const app = createAuthRoutes({
      service: f.service,
      origin,
      cookieName: "isolated",
      secure: true,
      ready: () => true,
    });

    expect(
      (
        await app.request("/code", {
          method: "POST",
          body: JSON.stringify({ email: "a@example.test" }),
        })
      ).status,
    ).toBe(403);

    const request = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    expect((await request("/code", { email: "A@example.test" })).status).toBe(200);

    const signed = await request("/verify", {
      email: "A@example.test",
      code: "012345",
      name: "Alice",
    });

    expect(signed.status).toBe(200);
    expect(signed.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect(signed.headers.get("set-cookie")).toMatch(/Secure/);
    expect(signed.headers.get("set-cookie")).toMatch(/Path=\/api/);
    expect(JSON.stringify(await signed.json())).not.toContain("email");
    const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
    expect((await app.request("/session", { headers: { Cookie: cookie } })).status).toBe(200);

    const another = createAuthRoutes({
      service: f.service,
      origin,
      cookieName: "other",
      secure: true,
      ready: () => true,
    });

    expect(
      await (await another.request("/session", { headers: { Cookie: cookie } })).json(),
    ).toEqual({ user: null });
  });
});

describe("test and production codes", () => {
  it("uses 9999 through the real HTTP contract without sending locally", async () => {
    const f = fixture();

    const service = createAuthService({
      ...f.options,
      testMode: true,
      mailDelivery: false,
      send: createTestMailSender(),
    });

    const routes = createAuthRoutes({
      service,
      origin: "http://localhost",
      cookieName: "test",
      secure: false,
      ready: () => true,
    });

    const post = (path: string, data: unknown) =>
      routes.request(path, {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

    const response = await post("/code", { email: "test@example.test" });
    expect(await response.json()).toMatchObject({
      codeLength: 4,
      message: expect.stringContaining("No email was sent"),
    });
    expect(f.sent).toHaveLength(0);
    expect(
      (await post("/verify", { email: "test@example.test", code: "9999", name: "Test" })).status,
    ).toBe(200);
    expect(
      (await post("/verify", { email: "test@example.test", code: "9999", name: "Test" })).status,
    ).toBe(401);
  });
  it("sends the fixed code in preview mode", async () => {
    const f = fixture();
    const service = createAuthService({ ...f.options, testMode: true });
    await service.request("preview@example.test");
    expect(f.sent[0]?.text).toContain("code is 9999.");
    expect(service.verify("preview@example.test", "9999", "Preview").user.name).toBe("Preview");
  });
  it("generates and sends six-digit codes in production and rejects the test code", async () => {
    const f = fixture();

    const service = createAuthService({
      db: f.options.db,
      secret: f.options.secret,
      send: f.options.send,
    });

    await service.request("prod@example.test");
    const code = f.sent[0]?.text.match(/code is (\d{6})\./)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    expect(() => service.verify("prod@example.test", "9999", "Production")).toThrow(/code/i);
    expect(service.verify("prod@example.test", code!, "Production").user.name).toBe("Production");
    expect(service.codeInstructions.message).not.toContain("9999");
  });
});

it("collects a display name only after verifying a new account's code and reuses it on later sign-in", async () => {
  const f = fixture();
  await f.service.request("new@example.test");
  expect(() => f.service.verify("new@example.test", "wrong")).toThrow(/incorrect/);

  expect(() => f.service.verify("new@example.test", "012345")).toThrow(
    expect.objectContaining({ status: 422 }),
  );

  const first = f.service.verify("new@example.test", "012345", "Shared name");
  expect(first.user.name).toBe("Shared name");
  f.service.logout(first.token);
  f.advance(60001);
  await f.service.request("new@example.test");
  const next = f.service.verify("new@example.test", "012345");
  expect(next.user).toEqual(first.user);
});

it("asks legacy accounts to set their shared name once after a valid code", async () => {
  const f = fixture();
  const id = "e6de83f5-49e2-4e89-8bf0-1829fb77b099";
  f.connection.db.$client
    .prepare("INSERT INTO users (id,email,name,created_at) VALUES (?,?,?,?)")
    .run(id, "legacy@example.test", "Old handle", 1);
  await f.service.request("legacy@example.test");
  expect(() => f.service.verify("legacy@example.test", "000000")).toThrow(/incorrect/);
  expect(() => f.service.verify("legacy@example.test", "012345")).toThrow(/Anzeigenamen/);
  const confirmed = f.service.verify("legacy@example.test", "012345", "Office Name");
  expect(confirmed.user).toEqual({ id, name: "Office Name" });
  f.advance(60001);
  await f.service.request("legacy@example.test");
  expect(f.service.verify("legacy@example.test", "012345").user).toEqual(confirmed.user);
});

describe("test accounts", () => {
  it("numbers copies from 2, signs them in with the test code and lists them newest first", async () => {
    const f = fixture();
    const service = createAuthService({ ...f.options, testMode: true });

    const first = service.createTestAccount("vigla.test-week", "Test week");
    f.advance(1000);
    const second = service.createTestAccount("vigla.test-week", "Test week");
    f.advance(1000);
    // A longer base that starts with the same text is a different scenario.
    const other = service.createTestAccount("vigla.test-week-long", "Long");

    expect([first.email, second.email, other.email]).toEqual([
      `vigla.test-week@${testAccountDomain}`,
      `vigla.test-week.2@${testAccountDomain}`,
      `vigla.test-week-long@${testAccountDomain}`,
    ]);
    expect(second.name).toBe("Test week 2");
    expect(service.testAccounts().map((account) => account.email)).toEqual([
      other.email,
      second.email,
      first.email,
    ]);

    await service.request(second.email);
    // The name is confirmed, so signing in needs no display name.
    expect(service.verify(second.email, "9999").user).toEqual({
      id: second.id,
      name: "Test week 2",
    });
  });

  it("neither lists nor deletes accounts outside the test domain", async () => {
    const f = fixture();
    const service = createAuthService({ ...f.options, testMode: true });
    await service.request("real@example.test");
    const real = service.verify("real@example.test", "9999", "Real");
    const seeded = service.createTestAccount("vigla.overdue", "Overdue");

    service.deleteTestAccount(real.user.id);
    service.deleteTestAccount(seeded.id);

    expect(service.testAccounts()).toEqual([]);
    expect(service.lookup(real.token)).toEqual(real.user);
  });

  it("refuses outside test mode and rejects invalid names", () => {
    const f = fixture();

    expect(() => f.service.createTestAccount("vigla.overdue", "Overdue")).toThrow(/test mode/);
    expect(() => f.service.testAccounts()).toThrow(/test mode/);
    expect(() => f.service.deleteTestAccount("any")).toThrow(/test mode/);

    const service = createAuthService({ ...f.options, testMode: true });

    expect(() => service.createTestAccount("vigla%", "Bad")).toThrow(/Invalid/);
  });
});
