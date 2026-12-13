import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  commandSchema,
  createRoomSchema,
  joinRoomSchema,
  letterSchema,
  roomInfoSchema,
  roomListSchema,
  savedTileSetSchema,
  snapshotSchema,
  tileSetSchema,
} from "./index.ts";

/** The parsed value, or undefined when the schema rejects the input. */
function parse(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? result.output : undefined;
}

/** The message of the first issue, as the tile editor and the API report it. */
function firstMessage(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? undefined : result.issues[0]?.message;
}

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const set = (tiles: { letter: string; count: number; points: number }[], name = "Set") => ({
  name,
  tiles,
});

const letters = set([{ letter: "A", count: 28, points: 1 }]);

describe("Vortoj contracts", () => {
  it.each([
    ["a", "A"],
    [" e ", "E"],
    ["ß", "ẞ"],
    ["*", "*"],
    ["ä", "Ä"],
    ["Ä", "Ä"],
    ["ñ", "Ñ"],
  ])("normalizes the letter %o to %o", (input, expected) => {
    expect(parse(letterSchema, input)).toBe(expected);
  });

  it.each(["", "AB", "1", "?", "**", "a".repeat(17), 1])("rejects the letter %o", (input) => {
    expect(parse(letterSchema, input)).toBeUndefined();
  });

  it("reports the letter rule in the editor's words", () => {
    expect(firstMessage(letterSchema, "AB")).toBe("Use one letter or * for a joker");
  });

  it("trims the set name and keeps the tiles normalized", () => {
    expect(
      parse(
        tileSetSchema,
        set(
          [
            { letter: "a", count: 27, points: 1 },
            { letter: "*", count: 1, points: 0 },
          ],
          "  Mine  ",
        ),
      ),
    ).toEqual({
      name: "Mine",
      tiles: [
        { letter: "A", count: 27, points: 1 },
        { letter: "*", count: 1, points: 0 },
      ],
    });
  });

  it.each([
    ["one letter", set([{ letter: "A", count: 28, points: 0 }])],
    ["the largest counts", set([{ letter: "A", count: 100, points: 20 }])],
    [
      "500 tiles",
      set(
        "ABCDE".split("").map((letter) => ({ letter, count: 100, points: 1 })),
        "n".repeat(48),
      ),
    ],
  ])("accepts a set with %s", (_name, input) => {
    expect(parse(tileSetSchema, input)).toEqual(input);
  });

  it.each([
    ["a blank name", { ...letters, name: "   " }],
    ["a long name", { ...letters, name: "n".repeat(49) }],
    ["no tiles", set([])],
    [
      "too many rows",
      set(Array.from({ length: 81 }, (_, i) => ({ letter: "A", count: 1, points: i % 20 }))),
    ],
    ["a fractional count", set([{ letter: "A", count: 28.5, points: 1 }])],
    ["a zero count", set([{ letter: "A", count: 0, points: 1 }])],
    ["a count over 100", set([{ letter: "A", count: 101, points: 1 }])],
    ["negative points", set([{ letter: "A", count: 28, points: -1 }])],
    ["points over 20", set([{ letter: "A", count: 28, points: 21 }])],
    ["a count that is not a number", set([{ letter: "A", count: Number("x"), points: 1 }])],
    ["a string count", { name: "Set", tiles: [{ letter: "A", count: "28", points: 1 }] }],
  ])("rejects a set with %s", (_name, input) => {
    expect(parse(tileSetSchema, input)).toBeUndefined();
    expect(firstMessage(tileSetSchema, input)).toEqual(expect.any(String));
  });

  it.each([
    ["Use one letter or * for a joker", set([{ letter: "AB", count: 28, points: 1 }])],
    ["Jokers must score zero", set([{ letter: "*", count: 28, points: 1 }])],
    ["A set must contain 28–500 tiles", set([{ letter: "A", count: 27, points: 1 }])],
    [
      "A set must contain 28–500 tiles",
      set("ABCDEF".split("").map((letter) => ({ letter, count: 84, points: 1 }))),
    ],
    [
      "Each letter may appear only once in the editor",
      set([
        { letter: "a", count: 14, points: 1 },
        { letter: "A", count: 14, points: 2 },
      ]),
    ],
    ["Add at least one letter", set([{ letter: "*", count: 28, points: 0 }])],
  ])("explains %o", (message, input) => {
    expect(firstMessage(tileSetSchema, input)).toBe(message);
  });

  it("reports a tile rule before a rule about the whole set", () => {
    expect(firstMessage(tileSetSchema, set([{ letter: "*", count: 1, points: 2 }]))).toBe(
      "Jokers must score zero",
    );
  });

  it("requires an ID on saved sets and keeps the set rules", () => {
    expect(parse(savedTileSetSchema, { ...letters, id: "s1" })).toEqual({ ...letters, id: "s1" });
    expect(parse(savedTileSetSchema, letters)).toBeUndefined();
    expect(
      firstMessage(savedTileSetSchema, {
        ...set([{ letter: "*", count: 28, points: 0 }]),
        id: "s",
      }),
    ).toBe("Add at least one letter");
  });

  it("trims room and player names and makes the player name optional", () => {
    expect(parse(createRoomSchema, { title: "  Room ", tileSetId: "en", other: 1 })).toEqual({
      title: "Room",
      tileSetId: "en",
    });
    expect(parse(createRoomSchema, { title: "R", tileSetId: "en", playerName: " Ada " })).toEqual({
      title: "R",
      tileSetId: "en",
      playerName: "Ada",
    });
    expect(parse(joinRoomSchema, {})).toEqual({});
    expect(parse(joinRoomSchema, { playerName: " Bo " })).toEqual({ playerName: "Bo" });
  });

  it.each([
    { title: " ", tileSetId: "en" },
    { title: "t".repeat(81), tileSetId: "en" },
    { title: "Room", tileSetId: "" },
    { title: "Room", tileSetId: "x".repeat(101) },
    { title: "Room", tileSetId: "en", playerName: " " },
    { title: "Room", tileSetId: "en", playerName: "n".repeat(33) },
  ])("rejects the room %o", (input) => {
    expect(parse(createRoomSchema, input)).toBeUndefined();
    expect(firstMessage(createRoomSchema, input)).toEqual(expect.any(String));
  });

  it("parses each command kind and drops unknown fields", () => {
    const base = { commandId: uuid(1), version: 0 };
    expect(parse(commandSchema, { ...base, kind: "start", extra: 1 })).toEqual({
      ...base,
      kind: "start",
    });
    expect(parse(commandSchema, { ...base, kind: "pass" })).toEqual({ ...base, kind: "pass" });
    expect(
      parse(commandSchema, {
        ...base,
        kind: "place",
        placements: [
          { tileId: uuid(2), row: 0, col: 14 },
          { tileId: uuid(3), row: 14, col: 0, letter: " ß " },
        ],
      }),
    ).toEqual({
      ...base,
      kind: "place",
      placements: [
        { tileId: uuid(2), row: 0, col: 14 },
        { tileId: uuid(3), row: 14, col: 0, letter: "ẞ" },
      ],
    });
    expect(
      parse(commandSchema, { ...base, kind: "vote", votes: [{ wordId: "w", approve: false }] }),
    ).toEqual({ ...base, kind: "vote", votes: [{ wordId: "w", approve: false }] });
    expect(parse(commandSchema, { ...base, kind: "exchange", tileIds: [uuid(4)] })).toEqual({
      ...base,
      kind: "exchange",
      tileIds: [uuid(4)],
    });
  });

  const command = { commandId: uuid(1), version: 3 };
  const placement = { tileId: uuid(2), row: 7, col: 7 };

  it.each([
    ["an unknown kind", { ...command, kind: "resign" }],
    ["no kind", command],
    ["a non-UUID command ID", { ...command, commandId: "c1", kind: "pass" }],
    [
      "a command ID with an invalid variant",
      { ...command, commandId: "00000000-0000-4000-0000-000000000001", kind: "pass" },
    ],
    ["a negative version", { ...command, version: -1, kind: "pass" }],
    ["a fractional version", { ...command, version: 1.5, kind: "pass" }],
    ["an unsafe version", { ...command, version: 2 ** 53, kind: "pass" }],
    ["no placements", { ...command, kind: "place", placements: [] }],
    [
      "eight placements",
      { ...command, kind: "place", placements: Array.from({ length: 8 }, () => placement) },
    ],
    ["a row off the board", { ...command, kind: "place", placements: [{ ...placement, row: 15 }] }],
    [
      "a fractional column",
      { ...command, kind: "place", placements: [{ ...placement, col: 1.5 }] },
    ],
    [
      "an invalid joker letter",
      { ...command, kind: "place", placements: [{ ...placement, letter: "AB" }] },
    ],
    ["no votes", { ...command, kind: "vote", votes: [] }],
    [
      "nine votes",
      {
        ...command,
        kind: "vote",
        votes: Array.from({ length: 9 }, () => ({ wordId: "w", approve: true })),
      },
    ],
    [
      "a long word ID",
      { ...command, kind: "vote", votes: [{ wordId: "w".repeat(33), approve: true }] },
    ],
    ["no tiles to exchange", { ...command, kind: "exchange", tileIds: [] }],
    [
      "eight tiles to exchange",
      { ...command, kind: "exchange", tileIds: Array.from({ length: 8 }, () => uuid(2)) },
    ],
  ])("rejects a command with %s", (_name, input) => {
    expect(parse(commandSchema, input)).toBeUndefined();
  });

  const tile = { id: uuid(5), letter: "A", points: 1 };

  const snapshot = {
    id: "room",
    title: "Room",
    ownerId: "u1",
    version: 4,
    phase: "voting",
    tileSet: letters,
    board: [{ ...tile, row: 7, col: 7, blank: false }],
    bagCount: 20,
    turnId: "u1",
    players: [{ id: "u1", name: "Ada", score: 3.5, tileCount: 7 }],
    you: { id: "u1", rack: [tile] },
    pending: {
      authorId: "u1",
      placements: [{ ...tile, row: 7, col: 8, blank: true }],
      words: [{ id: "w", text: "AA", points: 2 }],
      bonus: 0,
      votes: { w: { u2: true } },
      requiredApprovals: 1,
    },
    history: [{ text: "Ada played", at: 1 }],
  };

  it("reads a room snapshot and drops unknown fields", () => {
    expect(parse(snapshotSchema, { ...snapshot, secret: "x" })).toEqual(snapshot);
    expect(parse(snapshotSchema, { ...snapshot, pending: null })).toEqual({
      ...snapshot,
      pending: null,
    });
  });

  it.each([
    ["an unknown phase", { ...snapshot, phase: "paused" }],
    ["no pending field", { ...snapshot, pending: undefined }],
    ["a rack tile with a bad ID", { ...snapshot, you: { id: "u1", rack: [{ ...tile, id: "t" }] } }],
    ["an invalid tile set", { ...snapshot, tileSet: set([]) }],
    ["a fractional bag count", { ...snapshot, bagCount: 1.5 }],
    [
      "a non-boolean vote",
      { ...snapshot, pending: { ...snapshot.pending, votes: { w: { u2: "yes" } } } },
    ],
  ])("rejects a snapshot with %s", (_name, input) => {
    expect(parse(snapshotSchema, input)).toBeUndefined();
  });

  it("bounds room info and reads the room list", () => {
    const info = { id: "r", title: "Room", phase: "waiting", playerCount: 4 };
    expect(parse(roomInfoSchema, info)).toEqual(info);
    expect(parse(roomInfoSchema, { ...info, playerCount: 0 })).toBeUndefined();
    expect(parse(roomInfoSchema, { ...info, playerCount: 5 })).toBeUndefined();
    const { playerCount: _count, ...listed } = info;
    const row = { ...listed, turnId: "u", version: 1, updatedAt: 1_765_000_000_000 };
    expect(parse(roomListSchema, [row])).toEqual([row]);
    expect(parse(roomListSchema, [{ ...row, updatedAt: 1.5 }])).toBeUndefined();
  });
});
