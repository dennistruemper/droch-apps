import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { createAuthService, testAccountDomain } from "@repo/shared/auth";
import { createTestMailSender } from "@repo/shared/mail";
import { createTestSeeder, testScenarios } from "@repo/vigla/server";
import { createApplication } from "../http/index.ts";
import { copiesPerScenario, createTestAccounts, type TestScenarioSource } from "./index.ts";

const origin = "http://localhost:4000";
const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
  vi.restoreAllMocks();
});

function database(id: string) {
  const root = mkdtempSync(join(tmpdir(), `test-accounts-${id}-`));
  migrateDatabase(root, id, resolve(`migrations/${id}`));
  const connection = connectDatabase(root, id);
  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });

  return connection;
}

function fixture(seed?: TestScenarioSource["seed"]) {
  vi.spyOn(console, "info").mockImplementation(() => {});
  const clock = Date.parse("2026-12-16T11:00:00Z");
  let device = 0;

  const auth = createAuthService({
    db: database("auth").db,
    secret: "a".repeat(64),
    send: createTestMailSender(),
    testMode: true,
    now: () => clock,
  });

  const accounts = createTestAccounts({
    auth,
    origin,
    now: () => clock + 3 * 86400000,
    sources: [
      {
        appId: "vigla",
        appTitle: "Vigla",
        scenarios: testScenarios,
        seed:
          seed ??
          createTestSeeder(database("vigla").db, {
            now: () => clock,
            deviceId: () => `seeddevice${++device}`,
          }),
      },
    ],
  });

  const app = createApplication({
    ready: async () => true,
    readFrontend: async () => null,
    testAccountRoutes: accounts.routes(),
  });

  const create = (path: string, headers: Record<string, string> = { Origin: origin }) =>
    app.request(path, { method: "POST", headers });

  return { auth, accounts, app, create };
}

describe("test accounts", () => {
  it("seeds one account per scenario once and lists them on the page", async () => {
    const f = fixture();
    const first = f.accounts.seedMissing();

    expect(first).toMatchObject({ created: testScenarios.length });
    expect(first.records).toBeGreaterThan(500);
    expect(f.accounts.seedMissing()).toMatchObject({ created: 0, records: 0 });

    const response = await f.app.request("/test-accounts/");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(html).toContain(`vigla.test-week@${testAccountDomain}`);
    expect(html).toContain(`vigla.overdue@${testAccountDomain}`);
    expect(html).toContain("created 3 days ago");
    expect((await f.app.request("/test-accounts")).headers.get("location")).toBe("/test-accounts/");
    expect(await (await f.app.request("/")).text()).toContain('href="/test-accounts/"');
  });

  it("creates the next numbered copy and shows it after the redirect", async () => {
    const f = fixture();
    f.accounts.seedMissing();

    const response = await f.create("/test-accounts/vigla/overdue");
    const location = response.headers.get("location")!;

    expect(response.status).toBe(303);
    expect(location).toBe(
      `/test-accounts/?created=${encodeURIComponent(`vigla.overdue.2@${testAccountDomain}`)}`,
    );
    expect(await (await f.app.request(location)).text()).toContain(
      `Created <code>vigla.overdue.2@${testAccountDomain}</code>`,
    );
  });

  it("refuses cross-origin and unknown requests", async () => {
    const f = fixture();

    expect((await f.create("/test-accounts/vigla/overdue", {})).status).toBe(403);
    expect(
      (await f.create("/test-accounts/vigla/overdue", { Origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await f.create("/test-accounts/vigla/missing")).status).toBe(404);
    expect((await f.create("/test-accounts/Vigla%2E/overdue")).status).toBe(404);
    expect(f.auth.testAccounts()).toEqual([]);
  });

  it("stops at the copy limit for a scenario", async () => {
    const f = fixture(() => 1);

    for (let index = 0; index < copiesPerScenario; index++)
      f.auth.createTestAccount("vigla.test-week", "Test week");

    expect((await f.create("/test-accounts/vigla/test-week")).status).toBe(409);
    expect((await f.create("/test-accounts/vigla/overdue")).status).toBe(303);
  });

  it("removes the account when its seed fails", () => {
    const f = fixture(() => {
      throw new Error("refused");
    });

    expect(() => f.accounts.seedMissing()).toThrow("refused");
    expect(f.auth.testAccounts()).toEqual([]);
  });
});

it("has no test accounts page or link without test accounts", async () => {
  const app = createApplication({ ready: async () => true, readFrontend: async () => null });

  expect((await app.request("/test-accounts/")).status).toBe(404);
  expect((await app.request("/test-accounts/vigla/overdue", { method: "POST" })).status).toBe(404);
  expect(await (await app.request("/")).text()).not.toContain("test-accounts");
});
