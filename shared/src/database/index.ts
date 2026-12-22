/// <reference types="bun-types/sqlite" />
import { Database } from "bun:sqlite";
import * as v from "valibot";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export function connectDatabase(
  directory: string,
  id: string,
  options: { mustExist?: boolean } = {},
) {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error("Invalid database ID");

  if (!options.mustExist) mkdirSync(directory, { recursive: true, mode: 0o700 });

  const client = new Database(resolve(directory, `${id}.sqlite`), {
    create: !options.mustExist,
    readwrite: true,
    strict: true,
  });

  try {
    client.exec("PRAGMA busy_timeout = 5000");
    client.exec("PRAGMA journal_mode = WAL");
    client.exec("PRAGMA foreign_keys = ON");
    client.exec("PRAGMA synchronous = FULL");
  } catch (error) {
    client.close();
    throw error;
  }

  const db = drizzle({ client });

  return {
    db,
    ready(migrationsFolder: string) {
      try {
        const applied = v.parse(
          v.array(v.object({ hash: v.string() })),
          client.prepare("SELECT hash FROM __drizzle_migrations").all(),
        );

        const hashes = new Set(applied.map((migration) => migration.hash));

        return readMigrationFiles({ migrationsFolder }).every((migration) =>
          hashes.has(migration.hash),
        );
      } catch {
        return false;
      }
    },
    close: () => client.close(),
  };
}

export function migrateDatabase(directory: string, id: string, migrationsFolder: string) {
  const connection = connectDatabase(directory, id);

  try {
    migrate(connection.db, { migrationsFolder });

    if (!connection.ready(migrationsFolder)) throw new Error(`Incomplete migrations for ${id}`);
  } finally {
    connection.close();
  }
}
