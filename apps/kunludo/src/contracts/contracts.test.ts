import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  codeSchema,
  commandSchema,
  gameSchema,
  matchInputSchema,
  resultSchema,
  snapshotSchema,
  teamInputSchema,
  windowSchema,
} from "./index.ts";

/** The parsed value, or undefined when the schema rejects the input. */
function parse(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? result.output : undefined;
}

/** The message of the first issue, which the command endpoint returns. */
function firstMessage(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? undefined : result.issues[0]?.message;
}

const hour = 3_600_000;
const window = { start: 1_800_000_000_000, end: 1_800_000_000_000 + 2 * hour, buffer: 30 };
const match = { opponent: "TV Nord", venue: "Halle", home: true, window };
const team = { name: "Erste", club: "TTC", needed: 4, timezone: "Europe/Berlin" };

const command = (action: unknown) => ({
  commandId: "123e4567-e89b-42d3-a456-426614174000",
  version: 0,
  action,
});

describe("Kunludo contracts", () => {
  it.each([
    ["the shortest window", { start: 0, end: 1, buffer: 0 }],
    ["a full day", { start: 0, end: 24 * hour, buffer: 360 }],
    ["the latest time", { start: 4102444800000 - 1, end: 4102444800000, buffer: 0 }],
  ])("accepts %s", (_name, input) => {
    expect(parse(windowSchema, input)).toEqual(input);
  });

  it.each([
    ["an end before the start", { ...window, end: window.start }],
    ["more than a day", { start: 0, end: 24 * hour + 1, buffer: 0 }],
  ])("explains %s", (_name, input) => {
    expect(firstMessage(windowSchema, input)).toBe(
      "Ende muss nach Beginn liegen (maximal 24 Stunden).",
    );
  });

  it.each([
    { ...window, start: -1 },
    { ...window, end: 4102444800001 },
    { ...window, buffer: 361 },
    { ...window, buffer: 1.5 },
    { ...window, start: "0" },
  ])("rejects the window %o", (input) => {
    expect(parse(windowSchema, input)).toBeUndefined();
  });

  it("trims match text, allows an empty venue and drops unknown fields", () => {
    expect(parse(matchInputSchema, { ...match, opponent: " TV Nord ", venue: "  ", x: 1 })).toEqual(
      {
        ...match,
        venue: "",
      },
    );
    expect(parse(matchInputSchema, { ...match, opponent: "  " })).toBeUndefined();
    expect(parse(matchInputSchema, { ...match, opponent: "o".repeat(101) })).toBeUndefined();
    expect(parse(matchInputSchema, { ...match, venue: "v".repeat(201) })).toBeUndefined();
  });

  it("accepts team settings only in their exact shape", () => {
    expect(parse(teamInputSchema, { ...team, name: " Erste ", club: " " })).toEqual({
      ...team,
      club: "",
    });
    expect(parse(teamInputSchema, { ...team, extra: true })).toBeUndefined();
    expect(parse(teamInputSchema, { ...team, needed: 0 })).toBeUndefined();
    expect(parse(teamInputSchema, { ...team, needed: 101 })).toBeUndefined();
    expect(firstMessage(teamInputSchema, { ...team, timezone: "Mars/Olympus" })).toBe(
      "Ungültige Zeitzone",
    );
    expect(parse(teamInputSchema, { ...team, timezone: "UTC" })).toEqual({
      ...team,
      timezone: "UTC",
    });
  });

  it("normalizes join PINs before checking them", () => {
    expect(parse(commandSchema, command({ kind: "join", teamId: "t", pin: " ab12cd " }))).toEqual(
      command({ kind: "join", teamId: "t", pin: "AB12CD" }),
    );
    expect(
      parse(commandSchema, command({ kind: "join", teamId: "t", pin: "AB12C" })),
    ).toBeUndefined();
    expect(
      parse(commandSchema, command({ kind: "join", teamId: "t", pin: "AB-12C" })),
    ).toBeUndefined();
  });

  it.each([
    { kind: "create-team", team },
    { kind: "settings", teamId: "t", team },
    { kind: "promote", teamId: "t", userId: "u" },
    { kind: "remove", teamId: "t", userId: "u" },
    { kind: "rotate", teamId: "t" },
    { kind: "create-game", teamId: "t", game: match },
    { kind: "edit-game", teamId: "t", gameId: "g", game: match },
    { kind: "cancel", teamId: "t", gameId: "g" },
    { kind: "answer", teamId: "t", gameId: "g", answer: "maybe" },
    { kind: "set-answer", teamId: "t", gameId: "g", userId: "u", answer: "no" },
    { kind: "commit", teamId: "t", gameId: "g" },
    { kind: "release", teamId: "t", gameId: "g" },
    { kind: "propose", teamId: "t", gameId: "g", window },
    { kind: "vote", teamId: "t", gameId: "g", proposalId: "p", answer: "yes" },
    { kind: "adopt", teamId: "t", gameId: "g", proposalId: "p" },
    { kind: "reserve", teamId: "t", gameId: "g", userId: "u", add: false },
    {
      kind: "import",
      teamId: "t",
      calendar: "BEGIN:VCALENDAR",
      ownName: "Erste",
      selected: ["uid"],
    },
  ])("accepts the action %o", (action) => {
    expect(parse(commandSchema, command({ ...action, ignored: 1 }))).toEqual(command(action));
  });

  it.each([
    ["an unknown kind", command({ kind: "delete-team", teamId: "t" })],
    ["a missing ID", command({ kind: "rotate" })],
    ["an empty ID", command({ kind: "rotate", teamId: "" })],
    ["a long ID", command({ kind: "rotate", teamId: "t".repeat(81) })],
    ["an unknown answer", command({ kind: "answer", teamId: "t", gameId: "g", answer: "ja" })],
    ["a team with extra settings", command({ kind: "create-team", team: { ...team, x: 1 } })],
    [
      "an import without selection",
      command({ kind: "import", teamId: "t", calendar: "", ownName: "E", selected: [] }),
    ],
    [
      "an oversized import",
      command({
        kind: "import",
        teamId: "t",
        calendar: "c".repeat(500001),
        ownName: "E",
        selected: ["u"],
      }),
    ],
    [
      "too many selected events",
      command({
        kind: "import",
        teamId: "t",
        calendar: "",
        ownName: "E",
        selected: Array.from({ length: 501 }, () => "u"),
      }),
    ],
    ["a non-UUID command ID", { ...command({ kind: "rotate", teamId: "t" }), commandId: "c" }],
    [
      "a command ID with an invalid version digit",
      {
        ...command({ kind: "rotate", teamId: "t" }),
        commandId: "123e4567-e89b-02d3-a456-426614174000",
      },
    ],
    ["a negative version", { ...command({ kind: "rotate", teamId: "t" }), version: -1 }],
    ["a fractional version", { ...command({ kind: "rotate", teamId: "t" }), version: 0.5 }],
  ])("rejects a command with %s", (_name, input) => {
    expect(parse(commandSchema, input)).toBeUndefined();
  });

  it("returns the German window and time zone messages from a command", () => {
    expect(
      firstMessage(
        commandSchema,
        command({ kind: "propose", teamId: "t", gameId: "g", window: { ...window, end: 0 } }),
      ),
    ).toBe("Ende muss nach Beginn liegen (maximal 24 Stunden).");
    expect(
      firstMessage(
        commandSchema,
        command({ kind: "create-team", team: { ...team, timezone: "Nowhere" } }),
      ),
    ).toBe("Ungültige Zeitzone");
  });

  const game = {
    ...match,
    id: "g",
    revision: 1,
    cancelled: false,
    responses: { u: { answer: "yes", revision: 1 } },
    proposals: [{ id: "p", window, votes: { u: "no" }, by: "u" }],
    reserves: ["u"],
    sourceUid: null,
    sourceName: null,
    notice: "",
  };

  it("reads stored games", () => {
    expect(parse(gameSchema, { ...game, extra: 1 })).toEqual(game);
    expect(parse(gameSchema, { ...game, sourceUid: undefined })).toBeUndefined();
    expect(
      parse(gameSchema, { ...game, responses: { u: { answer: "ja", revision: 1 } } }),
    ).toBeUndefined();
  });

  const member = { id: "u", name: "Ada", role: "admin" };

  const view = {
    id: "g",
    teamId: "t",
    opponent: "TV Nord",
    venue: "",
    home: false,
    window,
    revision: 2,
    cancelled: false,
    notice: "",
    imported: false,
    calendarUid: null,
    mine: "committed",
    conflicts: [],
    sameDay: ["h"],
    committed: true,
    ready: 3,
    uncertain: 1,
    needed: 4,
    members: [{ ...member, state: "stale", reserve: false }],
    proposals: [{ id: "p", window, mine: null, yes: 1, maybe: 0, no: 0 }],
  };

  const snapshot = {
    version: 3,
    teams: [{ ...team, id: "t", role: "admin", members: [member] }],
    games: [view],
  };

  it("reads snapshots, results and codes", () => {
    expect(parse(snapshotSchema, snapshot)).toEqual(snapshot);
    expect(parse(resultSchema, { snapshot, message: "Gespeichert" })).toEqual({
      snapshot,
      message: "Gespeichert",
    });
    expect(parse(resultSchema, { snapshot, teamId: "t", message: "" })).toEqual({
      snapshot,
      teamId: "t",
      message: "",
    });
    expect(parse(codeSchema, { teamId: "t", pin: "AB12CD", version: 0 })).toEqual({
      teamId: "t",
      pin: "AB12CD",
      version: 0,
    });
    expect(parse(codeSchema, { teamId: "t", pin: "ab12cd", version: 0 })).toBeUndefined();
  });

  it.each([
    ["a team with an unknown field", { ...snapshot, teams: [{ ...snapshot.teams[0], secret: 1 }] }],
    ["an unknown member state", { ...snapshot, games: [{ ...view, mine: "late" }] }],
    ["an unknown role", { ...snapshot, teams: [{ ...snapshot.teams[0], role: "owner" }] }],
    ["a fractional version", { ...snapshot, version: 1.5 }],
  ])("rejects a snapshot with %s", (_name, input) => {
    expect(parse(snapshotSchema, input)).toBeUndefined();
  });
});
