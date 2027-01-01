import { afterEach, describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, readFileSync, cpSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import * as v from "valibot";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import { createTeamService } from "./service.ts";
import { accountIds, createRoutes } from "./index.ts";
import { profiles } from "./schema.ts";
import { teamInputSchema, type Action } from "../contracts/index.ts";

const alice = { id: "alice", name: "Alice" },
  bob = { id: "bob", name: "Bob" },
  charlie = { id: "charlie", name: "Charlie" };

const dispose: (() => void)[] = [];

afterEach(() => {
  for (const f of dispose.splice(0)) f();
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "kunludo-"));
  migrateDatabase(directory, "kunludo", resolve("migrations/kunludo"));
  const connection = connectDatabase(directory, "kunludo");
  dispose.push(() => {
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const secret = "s".repeat(64),
    now = Date.parse("2026-08-01T00:00Z"),
    service = createTeamService(connection.db, { secret, now: () => now });

  const send = (u: typeof alice, action: Action) =>
    service.command(u, { commandId: randomUUID(), version: service.snapshot(u).version, action });

  const create = (u = alice, name = "Team", club = "Club A") =>
    send(u, { kind: "create-team", team: { name, club, timezone: "Europe/Berlin", needed: 4 } })
      .teamId!;

  const enter = (tid: string, u = bob) =>
    send(u, { kind: "join", teamId: tid, pin: service.code(tid, alice).pin });

  const game = (tid: string, start = "2026-11-20T18:00Z", opponent = "Visitors") => {
    send(alice, {
      kind: "create-game",
      teamId: tid,
      game: {
        opponent,
        venue: "Hall",
        home: true,
        window: { start: Date.parse(start), end: Date.parse(start) + 7200000, buffer: 30 },
      },
    });

    return service.snapshot(alice).games.findLast((g) => g.teamId === tid)!;
  };

  return { service, connection, send, create, enter, game, secret, now, directory };
}

describe("teams, privacy and transactional planning", () => {
  it("reports accounts without the people admins added by name", () => {
    const f = fixture(),
      teamId = f.create();

    f.enter(teamId);
    f.send(alice, { kind: "add-guest", teamId, name: "Grandpa" });

    expect(accountIds(f.connection.db).toSorted()).toEqual(["alice", "bob"]);
  });

  it("creates the account as admin, uses one identity across unrestricted clubs and rejects named rosters", () => {
    const f = fixture(),
      a = f.create(alice, "Adults", "Club A"),
      b = f.create(alice, "Boys", "Club B");

    f.enter(a);
    f.enter(b);
    const s = f.service.snapshot(bob);
    expect(s.teams.map((t) => t.club)).toEqual(["Club A", "Club B"]);
    expect(s.teams.every((t) => t.members.find((m) => m.id === bob.id)?.name === "Bob")).toBe(true);
    expect(
      v.safeParse(teamInputSchema, {
        name: "X",
        club: "",
        needed: 4,
        timezone: "Europe/Berlin",
        creatorName: "Fake",
      }).success,
    ).toBe(false);
    expect(f.service.snapshot(charlie).teams).toEqual([]);
    expect(() => f.service.code(a, bob)).toThrow(/Admins/);
  });
  it("promotes joined users, protects the last admin, and atomically rotates PIN on removal with safe retries", () => {
    const f = fixture(),
      tid = f.create(),
      old = f.service.code(tid, alice);

    f.enter(tid);
    expect(old.pin).toMatch(/^[A-Z0-9]{6}$/);
    expect(() => f.send(bob, { kind: "remove", teamId: tid, userId: alice.id })).toThrow(/Admins/);
    expect(() => f.send(alice, { kind: "remove", teamId: tid, userId: alice.id })).toThrow(
      /weiteren Admin/,
    );
    f.send(alice, { kind: "promote", teamId: tid, userId: bob.id });

    const cmd = {
      commandId: randomUUID(),
      version: f.service.snapshot(alice).version,
      action: { kind: "remove", teamId: tid, userId: bob.id } as const,
    };

    f.service.command(alice, cmd);
    const next = f.service.code(tid, alice);
    expect(next.teamId).toBe(tid);
    expect(next.pin).not.toBe(old.pin);
    f.service.command(alice, cmd);
    expect(f.service.code(tid, alice)).toEqual(next);
    expect(f.service.snapshot(bob).teams).toEqual([]);
    expect(() => f.send(bob, { kind: "join", teamId: tid, pin: old.pin })).toThrow(/ungültig/);
    f.send(bob, { kind: "join", teamId: tid, pin: next.pin });
    expect(f.service.snapshot(bob).teams).toHaveLength(1);
    expect(JSON.stringify(f.service.snapshot(alice))).not.toContain(next.pin);
    const stored = f.connection.db.$client.prepare("SELECT pin_box,pin_digest FROM teams").get();
    expect(JSON.stringify(stored)).not.toContain(next.pin);
  });
  it("does not rotate on session changes, preserves another team, and checks cross-team targets", () => {
    const f = fixture(),
      a = f.create(),
      b = f.create(alice, "Other", "Club B");

    f.enter(a);
    f.enter(b);
    const before = f.service.code(a, alice);
    expect(f.service.code(a, { ...alice })).toEqual(before);
    f.send(alice, { kind: "remove", teamId: a, userId: bob.id });
    expect(f.service.snapshot(bob).teams.map((t) => t.id)).toEqual([b]);
    expect(() =>
      f.send(bob, {
        kind: "create-game",
        teamId: a,
        game: {
          opponent: "X",
          venue: "",
          home: true,
          window: { start: f.now + 10000, end: f.now + 20000, buffer: 0 },
        },
      }),
    ).toThrow(/nicht verfügbar/);
    const g = f.game(b);
    expect(() => f.send(alice, { kind: "cancel", teamId: a, gameId: g.id })).toThrow(
      /nicht verfügbar/,
    );
  });
  it("prevents double-counting across hidden teams, protects privacy and serializes overlapping commitments", () => {
    const f = fixture(),
      a = f.create(),
      b = f.create(alice, "Secret Boys", "Secret club");

    f.enter(a);

    const ga = f.game(a),
      gb = f.game(b, "2026-11-20T19:00Z", "Private opponent");

    f.send(alice, { kind: "answer", teamId: a, gameId: ga.id, answer: "yes" });
    f.send(alice, { kind: "answer", teamId: b, gameId: gb.id, answer: "yes" });
    expect(
      f.service.snapshot(alice).games.every((g) => g.mine === "pending" && g.ready === 0),
    ).toBe(true);
    const guest = JSON.stringify(f.service.snapshot(bob));
    expect(guest).not.toContain("Secret");
    expect(guest).not.toContain("Private opponent");
    expect(f.service.snapshot(bob).games[0]!.members.find((m) => m.id === alice.id)?.state).toBe(
      "pending",
    );
    const v = f.service.snapshot(alice).version;
    f.send(alice, { kind: "commit", teamId: a, gameId: ga.id });
    expect(() =>
      f.service.command(alice, {
        commandId: randomUUID(),
        version: v,
        action: { kind: "commit", teamId: b, gameId: gb.id },
      }),
    ).toThrow(/geändert/);
    f.send(alice, { kind: "commit", teamId: b, gameId: gb.id });
    const s = f.service.snapshot(alice);
    expect(s.games.filter((g) => g.committed)).toHaveLength(1);
    expect(s.games.find((g) => g.id === ga.id)?.mine).toBe("elsewhere");
    expect(f.service.snapshot(bob).games[0]!.members.find((m) => m.id === alice.id)?.state).toBe(
      "elsewhere",
    );
  });
  it("supports both non-overlapping games and reconfirms reschedules, polls and reserves", () => {
    const f = fixture(),
      a = f.create(),
      b = f.create(),
      g = f.game(a),
      h = f.game(b, "2026-11-21T18:00Z");

    f.enter(a);

    for (const [tid, x] of [
      [a, g],
      [b, h],
    ] as const)
      f.send(alice, { kind: "commit", teamId: tid, gameId: x.id });
    expect(f.service.snapshot(alice).games.filter((g) => g.committed)).toHaveLength(2);
    f.send(alice, { kind: "reserve", teamId: a, gameId: g.id, userId: bob.id, add: true });
    expect(f.service.snapshot(alice).games.find((v) => v.id === g.id)!.ready).toBe(1);
    const window = { start: g.window.start + 86400000, end: g.window.end + 86400000, buffer: 30 };
    f.send(bob, { kind: "propose", teamId: a, gameId: g.id, window });
    const p = f.service.snapshot(alice).games.find((v) => v.id === g.id)!.proposals[0]!;
    f.send(bob, { kind: "vote", teamId: a, gameId: g.id, proposalId: p.id, answer: "yes" });
    f.send(alice, { kind: "adopt", teamId: a, gameId: g.id, proposalId: p.id });
    const updated = f.service.snapshot(alice).games.find((v) => v.id === g.id)!;
    expect(updated.mine).toBe("stale");
    expect(updated.members.some((m) => m.reserve)).toBe(false);
    expect(updated.committed).toBe(false);
    expect(updated.proposals).toEqual([]);
  });
  it("imports both actual calendars, deduplicates per team, and preserves answers on unchanged re-import", () => {
    const f = fixture();

    for (const n of [3, 4]) {
      const tid = f.create(alice, `Team ${n}`),
        calendar = readFileSync(`e2e/fixtures/rendsburger-tsv-${n}.ics`, "utf8");

      const selected = [...calendar.matchAll(/^UID:\s*(.+)$/gm)].map((m) => m[1]!.trim());

      const action: Action = {
        kind: "import",
        teamId: tid,
        calendar,
        ownName: `Rendsburger TSV ${n}`,
        selected,
      };

      f.send(alice, action);
      const first = f.service.snapshot(alice).games.filter((g) => g.teamId === tid);
      expect(first).toHaveLength(20);
      f.send(alice, { kind: "answer", teamId: tid, gameId: first[0]!.id, answer: "yes" });
      f.send(alice, action);
      expect(f.service.snapshot(alice).games.filter((g) => g.teamId === tid)).toHaveLength(20);
      expect(f.service.snapshot(alice).games.find((g) => g.id === first[0]!.id)!.mine).toBe("yes");
    }

    const reopened = createTeamService(f.connection.db, { secret: f.secret, now: () => f.now });
    expect(reopened.snapshot(alice).games).toHaveLength(40);
  });
  it("bounds failed joining attempts and rejects command-ID reuse with different actions", () => {
    const f = fixture(),
      tid = f.create();

    for (let i = 0; i < 20; i++)
      expect(() => f.send(bob, { kind: "join", teamId: tid, pin: "000000" })).toThrow(
        /PIN|beitreten|Versuche/i,
      );

    expect(() => f.send(bob, { kind: "join", teamId: tid, pin: "000000" })).toThrow(
      expect.objectContaining({ status: 429 }),
    );

    const c = {
      commandId: randomUUID(),
      version: f.service.snapshot(alice).version,
      action: { kind: "rotate", teamId: tid } as const,
    };

    f.service.command(alice, c);
    expect(() =>
      f.service.command(alice, { ...c, action: { kind: "remove", teamId: tid, userId: alice.id } }),
    ).toThrow(/Anfrage-ID/);
  });
  it("enforces sessions, origin, runtime data and private HTTP/event payloads", async () => {
    const f = fixture(),
      tid = f.create();

    const routes = createRoutes({
      db: f.connection.db,
      joinSecret: f.secret,
      origin: "https://local.test",
      cookieName: "test",
      resolveUser: (token) => (token === "alice" ? alice : token === "bob" ? bob : null),
    });

    expect((await routes.request("/snapshot")).status).toBe(401);

    const headers = {
      Cookie: "test_auth=bob",
      "Content-Type": "application/json",
      Origin: "https://evil.test",
    };

    expect((await routes.request("/command", { method: "POST", headers, body: "{}" })).status).toBe(
      403,
    );
    expect(
      (await routes.request(`/teams/${tid}/code`, { headers: { Cookie: "test_auth=bob" } })).status,
    ).toBe(404);
    expect(
      (
        await routes.request("/command", {
          method: "POST",
          headers: { ...headers, Origin: "https://local.test" },
          body: JSON.stringify({
            commandId: randomUUID(),
            version: 0,
            action: {
              kind: "create-team",
              team: {
                name: "X",
                club: "",
                needed: 4,
                timezone: "Europe/Berlin",
                creatorName: "fake",
              },
            },
          }),
        })
      ).status,
    ).toBe(400);
    const abort = new AbortController();

    const events = await routes.request("/events", {
      headers: { Cookie: "test_auth=bob" },
      signal: abort.signal,
    });

    const reader = events.body!.getReader();
    const event = new TextDecoder().decode((await reader.read()).value);
    expect(event).not.toContain(tid);
    await reader.cancel();
    abort.abort();
  });
});

it("accepts unrelated accounts' team creation commands prepared at the same revision", async () => {
  const f = fixture();

  const routes = createRoutes({
    db: f.connection.db,
    joinSecret: f.secret,
    origin: "https://local.test",
    cookieName: "test",
    resolveUser: (token) => (token === "alice" ? alice : token === "bob" ? bob : null),
  });

  // Both clients prepare their commands before either write or an SSE update arrives.
  // Do not use fixture.send: it refreshes the revision immediately before each write.
  const aliceVersion = f.service.snapshot(alice).version;
  const bobBefore = f.service.snapshot(bob);
  expect(bobBefore.version).toBe(aliceVersion);

  const createTeam = (user: typeof alice, version: number) =>
    routes.request("/command", {
      method: "POST",
      headers: {
        Cookie: `test_auth=${user.id}`,
        Origin: "https://local.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        commandId: randomUUID(),
        version,
        action: {
          kind: "create-team",
          team: { name: `${user.name}'s team`, club: "", needed: 4, timezone: "Europe/Berlin" },
        },
      }),
    });

  const aliceResponse = await createTeam(alice, aliceVersion);
  expect(aliceResponse.status).toBe(200);

  const bobAfterAlice = f.service.snapshot(bob);
  expect(bobAfterAlice.teams).toEqual(bobBefore.teams);
  expect(bobAfterAlice.games).toEqual(bobBefore.games);
  expect(bobAfterAlice.version).toBeGreaterThan(bobBefore.version);

  const bobResponse = await createTeam(bob, bobBefore.version);
  expect(bobResponse.status).toBe(200);
  expect(f.service.snapshot(alice).teams.map((team) => team.name)).toEqual(["Alice's team"]);
  expect(f.service.snapshot(bob).teams.map((team) => team.name)).toEqual(["Bob's team"]);
});

it("saves an existing team's draft after an unrelated write and preserves receipts across service recreation", () => {
  const f = fixture();
  const aliceTeam = f.create(alice, "Alice's team");
  const bobTeam = f.create(bob, "Bob's team");

  const command = {
    commandId: randomUUID(),
    version: f.service.snapshot(alice).version,
    action: {
      kind: "settings",
      teamId: aliceTeam,
      team: { name: "Updated", club: "", needed: 5, timezone: "Europe/Berlin" },
    } as const,
  };

  f.send(bob, { kind: "rotate", teamId: bobTeam });
  const reopened = connectDatabase(f.directory, "kunludo", { mustExist: true });
  dispose.unshift(() => reopened.close());
  const restarted = createTeamService(reopened.db, { secret: f.secret, now: () => f.now });
  const saved = restarted.command(alice, command);
  expect(saved.snapshot.teams[0]!.name).toBe("Updated");
  expect(restarted.command(alice, command)).toEqual(saved);
  expect(restarted.snapshot(bob).teams.map((team) => team.name)).toEqual(["Bob's team"]);

  expect(() => restarted.command(alice, { ...command, commandId: randomUUID() })).toThrow(
    expect.objectContaining({ status: 409 }),
  );
});

it.each(["settings", "rotate", "remove"] as const)(
  "rejects a stale draft after a teammate's %s, including invisible PIN changes and lost membership",
  (kind) => {
    const f = fixture();
    const teamId = f.create();
    f.enter(teamId);
    f.send(alice, { kind: "promote", teamId, userId: bob.id });
    const version = f.service.snapshot(alice).version;
    const team = { name: "Changed", club: "", needed: 5, timezone: "Europe/Berlin" };

    f.send(bob, kind === "settings" ? { kind, teamId, team } : { kind, teamId, userId: alice.id });
    const restarted = createTeamService(f.connection.db, { secret: f.secret, now: () => f.now });
    expect(() =>
      restarted.command(alice, {
        commandId: randomUUID(),
        version,
        action: { kind: "settings", teamId, team: { ...team, name: "Stale overwrite" } },
      }),
    ).toThrow(expect.objectContaining({ status: 409 }));
    expect(restarted.snapshot(bob).teams[0]!.name).toBe(kind === "settings" ? "Changed" : "Team");
  },
);

it("rejects stale writes when a shared player's private team schedule changes", () => {
  const f = fixture();
  const visibleTeam = f.create(alice, "Visible");
  const privateTeam = f.create(bob, "Private");
  f.enter(visibleTeam, charlie);
  f.send(charlie, { kind: "join", teamId: privateTeam, pin: f.service.code(privateTeam, bob).pin });
  const game = f.game(visibleTeam);
  f.send(charlie, { kind: "answer", teamId: visibleTeam, gameId: game.id, answer: "yes" });
  const before = f.service.snapshot(alice);
  const version = before.version;
  expect(before.games[0]!.members.find((member) => member.id === charlie.id)!.state).toBe("yes");

  f.send(bob, {
    kind: "create-game",
    teamId: privateTeam,
    game: { opponent: "Secret opponent", venue: "Private hall", home: true, window: game.window },
  });
  const hiddenGame = f.service.snapshot(bob).games[0]!;
  f.send(charlie, { kind: "answer", teamId: privateTeam, gameId: hiddenGame.id, answer: "yes" });
  const after = f.service.snapshot(alice);
  expect(after.games[0]!.members.find((member) => member.id === charlie.id)!.state).toBe("pending");
  expect(JSON.stringify(after)).not.toContain("Secret opponent");
  expect(() =>
    f.service.command(alice, {
      commandId: randomUUID(),
      version,
      action: { kind: "answer", teamId: visibleTeam, gameId: game.id, answer: "yes" },
    }),
  ).toThrow(expect.objectContaining({ status: 409 }));
});

it("invalidates teammate drafts after an account name refresh and rejects future revisions", () => {
  const f = fixture();
  const teamId = f.create();
  f.enter(teamId);
  const version = f.service.snapshot(bob).version;

  f.service.snapshot({ ...alice, name: "Renamed Alice" });

  const command = {
    commandId: randomUUID(),
    version,
    action: {
      kind: "create-team",
      team: { name: "New", club: "", needed: 4, timezone: "UTC" },
    } as const,
  };

  expect(() => f.service.command(bob, command)).toThrow(expect.objectContaining({ status: 409 }));
  expect(() =>
    f.service.command(bob, { ...command, version: f.service.snapshot(bob).version + 1 }),
  ).toThrow(expect.objectContaining({ status: 409 }));
});

it("upgrades an existing SQLite file without accepting drafts older than the migration baseline", () => {
  const directory = mkdtempSync(join(tmpdir(), "kunludo-upgrade-"));
  dispose.push(() => rmSync(directory, { recursive: true, force: true }));
  const oldMigrations = join(directory, "old-migrations");
  cpSync(resolve("migrations/kunludo"), oldMigrations, { recursive: true });
  const journalPath = join(oldMigrations, "meta/_journal.json");

  const journal = v.parse(
    v.looseObject({ entries: v.array(v.unknown()) }),
    JSON.parse(readFileSync(journalPath, "utf8")),
  );

  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 2) }));
  migrateDatabase(directory, "kunludo", oldMigrations);
  const legacy = connectDatabase(directory, "kunludo");

  try {
    // Seed only tables that existed before conflict revisions were introduced.
    legacy.db.run("INSERT INTO profiles (id, name) VALUES ('alice', 'Alice')");
    legacy.db.run(
      "INSERT INTO teams VALUES ('legacy-team', 'Before upgrade', '', 4, 'UTC', 'unused', 'unused', '[]')",
    );
    legacy.db.run("INSERT INTO memberships VALUES ('legacy-team', 'alice', 'admin')");
    legacy.db.run("UPDATE revision SET value = 7 WHERE id = 1");
  } finally {
    legacy.close();
  }

  migrateDatabase(directory, "kunludo", resolve("migrations/kunludo"));
  migrateDatabase(directory, "kunludo", resolve("migrations/kunludo"));
  const upgraded = connectDatabase(directory, "kunludo");

  try {
    const service = createTeamService(upgraded.db, { secret: "s".repeat(64) });

    const command = {
      commandId: randomUUID(),
      version: 6,
      action: {
        kind: "create-team",
        team: { name: "After upgrade", club: "", needed: 4, timezone: "UTC" },
      } as const,
    };

    expect(() => service.command(alice, command)).toThrow(expect.objectContaining({ status: 409 }));
    const saved = service.command(alice, { ...command, version: 7 });
    expect(saved.snapshot.version).toBe(8);
    expect(saved.snapshot.teams.map((team) => team.name)).toEqual([
      "Before upgrade",
      "After upgrade",
    ]);
  } finally {
    upgraded.close();
  }
});

it("withdraws private team snapshots immediately on an open stream after removal", async () => {
  const f = fixture(),
    tid = f.create();

  f.enter(tid);

  const routes = createRoutes({
    db: f.connection.db,
    joinSecret: f.secret,
    origin: "https://local.test",
    cookieName: "test",
    resolveUser: (t) => (t === "alice" ? alice : t === "bob" ? bob : null),
  });

  const stream = await routes.request("/events", { headers: { Cookie: "test_auth=bob" } });
  const reader = stream.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain(tid);

  const response = await routes.request("/command", {
    method: "POST",
    headers: {
      Cookie: "test_auth=alice",
      Origin: "https://local.test",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      commandId: randomUUID(),
      version: f.service.snapshot(alice).version,
      action: { kind: "remove", teamId: tid, userId: bob.id },
    }),
  });

  expect(response.status).toBe(200);
  const next = new TextDecoder().decode((await reader.read()).value);
  expect(next).not.toContain(tid);
  expect(next).toContain('"teams":[]');
  await reader.cancel();
});

it("allows only team admins to update joined players' availability without overriding other commitments", () => {
  const f = fixture(),
    teamId = f.create();

  f.enter(teamId);
  const game = f.game(teamId);

  const action = {
    kind: "set-answer",
    teamId,
    gameId: game.id,
    userId: bob.id,
    answer: "yes",
  } as const;

  expect(() => f.send(bob, action)).toThrow(/Admins/);
  expect(() => f.send(charlie, action)).toThrow(/nicht verfügbar/);
  expect(() => f.send(alice, { ...action, userId: charlie.id })).toThrow(/beigetretene/);
  f.send(alice, action);
  expect(f.service.snapshot(bob).games[0]!.mine).toBe("yes");
  expect(f.service.snapshot(bob).games[0]!.ready).toBe(1);
  f.send(bob, { kind: "commit", teamId, gameId: game.id });
  f.send(alice, { ...action, answer: "no" });
  expect(f.service.snapshot(bob).games[0]!.mine).toBe("no");
  expect(f.service.snapshot(bob).games[0]!.committed).toBe(false);
  const otherId = f.create(alice, "Other club");
  f.enter(otherId);
  const otherGame = f.game(otherId);
  f.send(bob, { kind: "commit", teamId: otherId, gameId: otherGame.id });
  f.send(alice, action);
  expect(f.service.snapshot(bob).games.find((g) => g.id === game.id)!.mine).toBe("elsewhere");
  expect(f.service.snapshot(bob).games.find((g) => g.id === otherGame.id)!.committed).toBe(true);
  f.send(bob, { kind: "answer", teamId, gameId: game.id, answer: "maybe" });
  expect(f.service.snapshot(bob).games.find((g) => g.id === game.id)!.mine).toBe("maybe");
});

it("applies calendar cancellations to existing and newly imported matches idempotently", () => {
  const f = fixture(),
    teamId = f.create();

  const calendar = (cancelled: boolean) =>
    [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:cancelled-match",
      "DTSTART:20261120T180000Z",
      "SUMMARY:Our team - Visitors",
      `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

  const action = (cancelled: boolean): Extract<Action, { kind: "import" }> => ({
    kind: "import",
    teamId,
    calendar: calendar(cancelled),
    ownName: "Our team",
    selected: ["cancelled-match"],
  });

  f.send(alice, action(false));
  const game = f.service.snapshot(alice).games[0]!;
  f.send(alice, { kind: "commit", teamId, gameId: game.id });
  f.send(alice, action(true));
  const cancelled = f.service.snapshot(alice).games[0]!;
  expect(cancelled.cancelled).toBe(true);
  expect(cancelled.committed).toBe(false);
  expect(cancelled.ready).toBe(0);
  f.send(alice, action(true));
  expect(f.service.snapshot(alice).games[0]!.revision).toBe(cancelled.revision);
  const other = f.create(alice, "Other team");
  f.send(alice, { ...action(true), teamId: other });
  expect(f.service.snapshot(alice).games.find((g) => g.teamId === other)!.cancelled).toBe(true);
});

it("refreshes a confirmed account name in every team when its session reconnects", () => {
  const f = fixture();
  f.create(alice, "First");
  f.create(alice, "Second");
  const before = f.service.snapshot(alice).version;
  const changed = f.service.snapshot({ ...alice, name: "Shared name" });
  expect(
    changed.teams.every((t) =>
      t.members.some((m) => m.id === alice.id && m.name === "Shared name"),
    ),
  ).toBe(true);
  expect(changed.version).toBeGreaterThan(before);
  expect(f.service.snapshot({ ...alice, name: "Shared name" }).version).toBe(changed.version);
});

it("does not decode an unrelated team's game JSON when building a snapshot", () => {
  const f = fixture();
  const visible = f.create(alice, "Visible");
  const unrelated = f.create(charlie, "Unrelated");
  // Unrelated stored data must not be materialized into this viewer's snapshot.
  f.connection.db.$client
    .prepare("UPDATE teams SET games = ? WHERE id = ?")
    .run("not-json", unrelated);
  expect(f.service.snapshot(alice).teams.map((team) => team.id)).toEqual([visible]);
  expect(f.service.snapshot(bob).teams).toEqual([]);
});

describe("command validation messages", () => {
  /** Valibot's built-in texts, such as "Invalid length: Expected >=1 but received 0". */
  const valibotDefault = /Invalid \w+:|Expected|[Rr]eceived/u;
  const fallback = "Ungültige Anfrage.";
  const teamName = "Bitte gib einen Teamnamen ein.";
  const needed = "Bitte gib 1 bis 100 benötigte Spieler an.";
  const pin = "Die Team-PIN besteht aus 6 Buchstaben oder Ziffern.";
  const opponent = "Bitte gib einen Gegner ein.";
  const times = "Bitte gib gültige Zeiten für Beginn und Ende an.";
  const order = "Ende muss nach Beginn liegen (maximal 24 Stunden).";
  const buffer = "Der Puffer muss zwischen 0 und 360 Minuten liegen.";
  const answer = "Bitte antworte mit Ja, Vielleicht oder Nein.";
  const team = { name: "Team", club: "", needed: 4, timezone: "Europe/Berlin" };
  const start = Date.parse("2026-11-20T18:00Z");
  const window = { start, end: start + 7200000, buffer: 30 };
  const game = { opponent: "Gäste", venue: "Halle", home: true, window };
  const ids = { teamId: "t", gameId: "g" };

  const importing = {
    kind: "import",
    teamId: "t",
    calendar: "BEGIN:VCALENDAR",
    ownName: "Team",
    selected: ["uid"],
  };

  /** Every user-editable field of each command kind, plus internal ones as a spot check. */
  const cases: [string, unknown, string][] = [
    ["create-team: blank name", { kind: "create-team", team: { ...team, name: " " } }, teamName],
    [
      "create-team: long name",
      { kind: "create-team", team: { ...team, name: "n".repeat(101) } },
      "Der Teamname darf höchstens 100 Zeichen lang sein.",
    ],
    [
      "create-team: long club",
      { kind: "create-team", team: { ...team, club: "c".repeat(101) } },
      "Verein / Kategorie darf höchstens 100 Zeichen lang sein.",
    ],
    ["create-team: no players", { kind: "create-team", team: { ...team, needed: 0 } }, needed],
    ["create-team: 101 players", { kind: "create-team", team: { ...team, needed: 101 } }, needed],
    ["create-team: 2.5 players", { kind: "create-team", team: { ...team, needed: 2.5 } }, needed],
    [
      "create-team: empty players",
      { kind: "create-team", team: { ...team, needed: null } },
      needed,
    ],
    [
      "create-team: unknown time zone",
      { kind: "create-team", team: { ...team, timezone: "Mars/Base" } },
      "Ungültige Zeitzone",
    ],
    [
      "create-team: extra field",
      { kind: "create-team", team: { ...team, creatorName: "x" } },
      fallback,
    ],
    [
      "join: empty team ID",
      { kind: "join", teamId: "", pin: "ABC123" },
      "Bitte gib die Team-ID ein.",
    ],
    [
      "join: long team ID",
      { kind: "join", teamId: "t".repeat(81), pin: "ABC123" },
      "Team-ID oder PIN ungültig.",
    ],
    ["join: short PIN", { kind: "join", teamId: "t", pin: "abc" }, pin],
    ["join: PIN with symbols", { kind: "join", teamId: "t", pin: "abc-12" }, pin],
    ["join: empty PIN", { kind: "join", teamId: "t", pin: "" }, pin],
    [
      "settings: blank name",
      { kind: "settings", teamId: "t", team: { ...team, name: "" } },
      teamName,
    ],
    ["settings: players", { kind: "settings", teamId: "t", team: { ...team, needed: -1 } }, needed],
    ["settings: no team ID", { kind: "settings", team }, fallback],
    ["promote: empty user ID", { kind: "promote", teamId: "t", userId: "" }, fallback],
    ["remove: no user ID", { kind: "remove", teamId: "t" }, fallback],
    ["rotate: long team ID", { kind: "rotate", teamId: "t".repeat(81) }, fallback],
    [
      "create-game: blank opponent",
      { kind: "create-game", teamId: "t", game: { ...game, opponent: "  " } },
      opponent,
    ],
    [
      "create-game: long opponent",
      { kind: "create-game", teamId: "t", game: { ...game, opponent: "o".repeat(101) } },
      "Der Gegner darf höchstens 100 Zeichen lang sein.",
    ],
    [
      "create-game: long venue",
      { kind: "create-game", teamId: "t", game: { ...game, venue: "v".repeat(201) } },
      "Der Spielort darf höchstens 200 Zeichen lang sein.",
    ],
    [
      "create-game: home as text",
      { kind: "create-game", teamId: "t", game: { ...game, home: "yes" } },
      fallback,
    ],
    [
      "create-game: missing start",
      { kind: "create-game", teamId: "t", game: { ...game, window: { ...window, start: null } } },
      times,
    ],
    [
      "create-game: end before start",
      {
        kind: "create-game",
        teamId: "t",
        game: { ...game, window: { ...window, end: start - 1 } },
      },
      order,
    ],
    [
      "create-game: longer than a day",
      {
        kind: "create-game",
        teamId: "t",
        game: { ...game, window: { ...window, end: start + 86400001 } },
      },
      order,
    ],
    [
      "create-game: negative buffer",
      { kind: "create-game", teamId: "t", game: { ...game, window: { ...window, buffer: -1 } } },
      buffer,
    ],
    [
      "create-game: long buffer",
      { kind: "create-game", teamId: "t", game: { ...game, window: { ...window, buffer: 361 } } },
      buffer,
    ],
    [
      "edit-game: blank opponent",
      { kind: "edit-game", ...ids, game: { ...game, opponent: "" } },
      opponent,
    ],
    [
      "edit-game: year 2200",
      { kind: "edit-game", ...ids, game: { ...game, window: { ...window, end: 7258118400000 } } },
      times,
    ],
    ["edit-game: no game ID", { kind: "edit-game", teamId: "t", game }, fallback],
    ["cancel: empty game ID", { kind: "cancel", teamId: "t", gameId: "" }, fallback],
    ["answer: unknown answer", { kind: "answer", ...ids, answer: "perhaps" }, answer],
    ["answer: no game ID", { kind: "answer", teamId: "t", answer: "yes" }, fallback],
    ["set-answer: unknown answer", { kind: "set-answer", ...ids, userId: "u", answer: "" }, answer],
    ["set-answer: no user ID", { kind: "set-answer", ...ids, answer: "yes" }, fallback],
    ["commit: no team ID", { kind: "commit", gameId: "g" }, fallback],
    ["release: no game ID", { kind: "release", teamId: "t" }, fallback],
    [
      "propose: missing end",
      { kind: "propose", ...ids, window: { ...window, end: "18:00" } },
      times,
    ],
    [
      "propose: end before start",
      { kind: "propose", ...ids, window: { ...window, end: start } },
      order,
    ],
    ["propose: buffer", { kind: "propose", ...ids, window: { ...window, buffer: 400 } }, buffer],
    ["vote: unknown answer", { kind: "vote", ...ids, proposalId: "p", answer: "ja" }, answer],
    ["vote: no proposal ID", { kind: "vote", ...ids, answer: "yes" }, fallback],
    ["adopt: empty proposal ID", { kind: "adopt", ...ids, proposalId: "" }, fallback],
    ["reserve: add as text", { kind: "reserve", ...ids, userId: "u", add: "true" }, fallback],
    [
      "import: no calendar",
      { ...importing, calendar: null },
      "Bitte wähle eine Kalenderdatei aus.",
    ],
    [
      "import: large calendar",
      { ...importing, calendar: "x".repeat(500001) },
      "Datei zu groß (maximal 500 KB).",
    ],
    [
      "import: no recognised team",
      { ...importing, ownName: "" },
      "Kein eindeutiges Team erkannt. Bitte importiere einen Spielplan, in dem dein Team in jedem Spiel vorkommt.",
    ],
    [
      "import: long team name",
      { ...importing, ownName: "n".repeat(101) },
      "Der Teamname im Kalender darf höchstens 100 Zeichen lang sein.",
    ],
    [
      "import: nothing selected",
      { ...importing, selected: [] },
      "Bitte wähle mindestens ein Spiel aus.",
    ],
    [
      "import: too many selected",
      { ...importing, selected: Array.from({ length: 501 }, (_, i) => `uid-${i}`) },
      "Bitte wähle höchstens 500 Spiele auf einmal aus.",
    ],
    [
      "import: long calendar ID",
      { ...importing, selected: ["u".repeat(301)] },
      "Ungültige Spielauswahl.",
    ],
    ["import: no team ID", { ...importing, teamId: undefined }, fallback],
    ["unknown kind", { kind: "resign", teamId: "t" }, fallback],
  ];

  it.each(cases)("answers %s", async (_case, action, message) => {
    const f = fixture();

    const routes = createRoutes({
      db: f.connection.db,
      joinSecret: f.secret,
      origin: "https://local.test",
      cookieName: "test",
      resolveUser: (token) => (token === "alice" ? alice : null),
    });

    const response = await routes.request("/command", {
      method: "POST",
      headers: {
        Cookie: "test_auth=alice",
        Origin: "https://local.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ commandId: randomUUID(), version: 0, action }),
    });

    expect(response.status).toBe(400);
    const { error } = v.parse(v.object({ error: v.string() }), await response.json());
    expect(error).toBe(message);
    expect(error).not.toMatch(valibotDefault);
  });

  it.each([
    ["no body", null],
    [
      "a malformed command ID",
      { commandId: "c1", version: 0, action: { kind: "rotate", teamId: "t" } },
    ],
    [
      "a negative version",
      { commandId: randomUUID(), version: -1, action: { kind: "rotate", teamId: "t" } },
    ],
  ])("answers the generic text for %s", async (_case, body) => {
    const f = fixture();

    const routes = createRoutes({
      db: f.connection.db,
      joinSecret: f.secret,
      origin: "https://local.test",
      cookieName: "test",
      resolveUser: () => alice,
    });

    const response = await routes.request("/command", {
      method: "POST",
      headers: { Cookie: "test_auth=alice", Origin: "https://local.test" },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: fallback });
  });

  it("explains an imported game whose opponent is too long", () => {
    const f = fixture(),
      teamId = f.create();

    const calendar = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:long-match",
      "DTSTART:20261120T180000Z",
      `SUMMARY:Our team - ${"V".repeat(101)}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");

    expect(() =>
      f.send(alice, {
        kind: "import",
        teamId,
        calendar,
        ownName: "Our team",
        selected: ["long-match"],
      }),
    ).toThrow("Der Gegner darf höchstens 100 Zeichen lang sein.");
  });
});

describe("people without an account", () => {
  it("lets only admins add, answer for and delete them, keeping the join code", () => {
    const f = fixture(),
      tid = f.create();

    f.enter(tid);

    const pin = f.service.code(tid, alice).pin,
      g = f.game(tid);

    expect(() => f.send(bob, { kind: "add-guest", teamId: tid, name: "Heinz" })).toThrow(/Admins/);
    expect(f.send(alice, { kind: "add-guest", teamId: tid, name: "Heinz" }).message).toBe(
      "Heinz hinzugefügt.",
    );
    const heinz = f.service.snapshot(bob).teams[0]!.members.find((m) => m.name === "Heinz")!;
    expect(heinz).toMatchObject({ role: "member", guest: true });
    expect(
      f.service
        .snapshot(alice)
        .teams[0]!.members.filter((m) => !m.guest)
        .map((m) => m.id),
    ).toEqual([alice.id, bob.id]);

    expect(() => f.send(alice, { kind: "promote", teamId: tid, userId: heinz.id })).toThrow(
      /ohne Konto/,
    );
    expect(() =>
      f.send(bob, {
        kind: "set-answer",
        teamId: tid,
        gameId: g.id,
        userId: heinz.id,
        answer: "yes",
      }),
    ).toThrow(/Admins/);
    f.send(alice, {
      kind: "set-answer",
      teamId: tid,
      gameId: g.id,
      userId: heinz.id,
      answer: "yes",
    });
    f.send(alice, { kind: "reserve", teamId: tid, gameId: g.id, userId: heinz.id, add: true });
    const answered = f.service.snapshot(alice).games[0]!;
    expect(answered.ready).toBe(1);
    expect(answered.members.find((m) => m.id === heinz.id)).toMatchObject({
      state: "yes",
      reserve: true,
    });

    expect(() => f.send(bob, { kind: "remove", teamId: tid, userId: heinz.id })).toThrow(/Admins/);
    expect(f.send(alice, { kind: "remove", teamId: tid, userId: heinz.id }).message).toBe(
      "Person gelöscht.",
    );
    const after = f.service.snapshot(alice);
    expect(after.teams[0]!.members.map((m) => m.id)).toEqual([alice.id, bob.id]);
    expect(after.games[0]!.ready).toBe(0);
    expect(after.games[0]!.members.some((m) => m.reserve)).toBe(false);
    expect(f.service.code(tid, alice).pin).toBe(pin);
    expect(
      f.connection.db
        .select()
        .from(profiles)
        .all()
        .map((p) => p.id),
    ).not.toContain(heinz.id);
  });
});
