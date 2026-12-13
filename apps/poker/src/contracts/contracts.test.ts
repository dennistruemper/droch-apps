import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  createRoomSchema,
  deck,
  joinRoomSchema,
  roomIdSchema,
  roomInfoSchema,
  roomSnapshotSchema,
  roundAlertChangeSchema,
  roundCommandSchema,
  voteCommandSchema,
  voteSchema,
} from "./index.ts";

/** The parsed value, or undefined when the schema rejects the input. */
function parse(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? result.output : undefined;
}

const roomId = "0123456789abcdef01234567";

describe("poker contracts", () => {
  it("accepts exactly the deck's cards", () => {
    for (const card of deck) expect(parse(voteSchema, card)).toBe(card);

    for (const card of ["4", "100", "", 1, "☕ "]) expect(parse(voteSchema, card)).toBeUndefined();
  });

  it.each([roomId, "f".repeat(24)])("accepts the room ID %s", (id) => {
    expect(parse(roomIdSchema, id)).toBe(id);
  });

  it.each([
    "0123456789ABCDEF01234567",
    "0123456789abcdef0123456",
    "0123456789abcdef012345678",
    "g".repeat(24),
  ])("rejects the room ID %s", (id) => {
    expect(parse(roomIdSchema, id)).toBeUndefined();
  });

  it("trims names and titles and drops unknown fields", () => {
    expect(parse(createRoomSchema, { name: " Ada ", title: " Sprint ", admin: true })).toEqual({
      name: "Ada",
      title: "Sprint",
    });
    expect(parse(joinRoomSchema, { name: "n".repeat(32) })).toEqual({ name: "n".repeat(32) });
  });

  it.each([
    [createRoomSchema, { name: " ", title: "Sprint" }],
    [createRoomSchema, { name: "n".repeat(33), title: "Sprint" }],
    [createRoomSchema, { name: "Ada", title: "  " }],
    [createRoomSchema, { name: "Ada", title: "t".repeat(101) }],
    [joinRoomSchema, {}],
  ])("rejects %#", (schema, input) => {
    expect(parse(schema, input)).toBeUndefined();
  });

  it("accepts votes and withdrawn votes for positive integer rounds", () => {
    expect(parse(voteCommandSchema, { round: 1, vote: "13" })).toEqual({ round: 1, vote: "13" });
    expect(parse(voteCommandSchema, { round: 2, vote: null })).toEqual({ round: 2, vote: null });
    expect(parse(roundCommandSchema, { round: 3 })).toEqual({ round: 3 });

    for (const input of [
      { round: 0, vote: "1" },
      { round: 1.5, vote: "1" },
      { round: 2 ** 53, vote: "1" },
      { round: "1", vote: "1" },
      { round: 1 },
      { round: 1, vote: "4" },
    ])
      expect(parse(voteCommandSchema, input)).toBeUndefined();
    expect(parse(roundCommandSchema, { round: -1 })).toBeUndefined();
  });

  it("accepts round alert changes only in their exact shape", () => {
    expect(parse(roundAlertChangeSchema, { preference: "shuffleSound", enabled: true })).toEqual({
      preference: "shuffleSound",
      enabled: true,
    });
    expect(
      parse(roundAlertChangeSchema, { preference: "shuffleSound", enabled: true, extra: 1 }),
    ).toBeUndefined();
    expect(parse(roundAlertChangeSchema, { preference: "volume", enabled: true })).toBeUndefined();
    expect(parse(roundAlertChangeSchema, { preference: "shuffleSound" })).toBeUndefined();
  });

  const snapshot = {
    id: roomId,
    title: "Sprint",
    round: 1,
    version: 2,
    revealed: false,
    participants: [{ id: "p", name: "Ada", isCreator: true, hasVoted: true, vote: null }],
    you: {
      id: "p",
      isCreator: true,
      vote: "?",
      roundAlerts: { desktopNotifications: false, shuffleSound: true },
    },
  };

  it("reads a snapshot and drops unknown fields", () => {
    expect(parse(roomSnapshotSchema, { ...snapshot, token: "secret" })).toEqual(snapshot);
    expect(parse(roomInfoSchema, { id: roomId, title: "Sprint", participantCount: 0 })).toEqual({
      id: roomId,
      title: "Sprint",
      participantCount: 0,
    });
  });

  it.each([
    { ...snapshot, version: 0 },
    { ...snapshot, id: "room" },
    { ...snapshot, you: { ...snapshot.you, vote: "4" } },
    { ...snapshot, you: { ...snapshot.you, roundAlerts: { desktopNotifications: false } } },
    { ...snapshot, participants: [{ ...snapshot.participants[0], hasVoted: undefined }] },
  ])("rejects snapshot %#", (input) => {
    expect(parse(roomSnapshotSchema, input)).toBeUndefined();
  });
});
