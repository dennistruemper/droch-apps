import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { createTeamService } from "./service.ts";
import { createTestSeeder } from "./seed.ts";

const dispose: (() => void)[] = [];

afterEach(() => {
  for (const f of dispose.splice(0)) f();
});

function database() {
  const directory = mkdtempSync(join(tmpdir(), "kunludo-seed-"));
  migrateDatabase(directory, "kunludo", resolve("migrations/kunludo"));
  const connection = connectDatabase(directory, "kunludo");
  dispose.push(() => {
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  });

  return connection.db;
}

describe("Kunludo test scenarios", () => {
  const secret = "s".repeat(64),
    now = () => Date.parse("2026-08-01T10:30Z");

  it("seeds an admin with two people without an account", () => {
    const db = database();
    expect(createTestSeeder(db, { secret, now })("guests", "admin")).toBe(8);

    const snapshot = createTeamService(db, { secret, now }).snapshot({
      id: "admin",
      name: "Ada",
    });

    expect(snapshot.teams[0]).toMatchObject({ name: "Herren 2", role: "admin" });
    expect(snapshot.teams[0]!.members.map((m) => [m.name, m.guest])).toEqual([
      ["Ada", false],
      ["Opa Heinz", true],
      ["Lena", true],
    ]);
    expect(snapshot.games.map((g) => g.ready)).toEqual([2, 1]);
  });

  it("rejects unknown scenarios and a missing secret", () => {
    const db = database();
    expect(() => createTestSeeder(db, { secret, now })("other", "admin")).toThrow(/Unknown/);
    expect(() => createTestSeeder(db, { now })("guests", "admin")).toThrow(/AUTH_SECRET/);
  });
});
