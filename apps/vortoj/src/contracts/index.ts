import * as v from "valibot";
import { finiteNumberSchema, integerSchema, uuidSchema } from "@repo/shared/validation";

export const appDefinition = {
  id: "vortoj",
  title: "Vortoj",
  description: "Build words together. Take your turn whenever you’re ready.",
  themes: { light: "antique-paper", dark: "ink" },
} as const;

export const statusSchema = v.object({
  app: v.literal("vortoj"),
  stage: v.literal("foundation"),
});

export function normalizeLetter(letter: string) {
  const value = letter.trim().normalize("NFC");

  return value === "ß" ? "ẞ" : value.toUpperCase();
}

export const letterSchema = v.pipe(
  v.string(),
  v.maxLength(16),
  v.transform(normalizeLetter),
  v.check(
    (value) => value === "*" || /^\p{L}\p{M}*$/u.test(value),
    "Use one letter or * for a joker",
  ),
);

const bounded = (min: number, max: number) =>
  v.pipe(integerSchema, v.minValue(min), v.maxValue(max));

export const tileDefinitionSchema = v.pipe(
  v.object({ letter: letterSchema, count: bounded(1, 100), points: bounded(0, 20) }),
  v.check((tile) => tile.letter !== "*" || tile.points === 0, "Jokers must score zero"),
);

const tileSetEntries = {
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(48)),
  tiles: v.pipe(v.array(tileDefinitionSchema), v.minLength(1), v.maxLength(80)),
};

type TileSetFields = v.InferOutput<v.ObjectSchema<typeof tileSetEntries, undefined>>;

/** Rules about a whole set, checked once every tile is valid; each adds its own issue. */
const tileSetRules = <Set extends TileSetFields>() =>
  [
    v.check<Set, string>((set) => {
      const total = set.tiles.reduce((sum, tile) => sum + tile.count, 0);

      return total >= 28 && total <= 500;
    }, "A set must contain 28–500 tiles"),
    v.check<Set, string>(
      (set) => new Set(set.tiles.map((tile) => tile.letter)).size === set.tiles.length,
      "Each letter may appear only once in the editor",
    ),
    v.check<Set, string>(
      (set) => set.tiles.some((tile) => tile.letter !== "*"),
      "Add at least one letter",
    ),
  ] as const;

export const tileSetSchema = v.pipe(v.object(tileSetEntries), ...tileSetRules<TileSetFields>());

export type TileSet = v.InferOutput<typeof tileSetSchema>;

export const savedTileSetSchema = v.pipe(
  v.object({ ...tileSetEntries, id: v.string() }),
  ...tileSetRules<TileSetFields & { id: string }>(),
);

export const playerNameSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(32));
export const joinRoomSchema = v.object({ playerName: v.optional(playerNameSchema) });

export const createRoomSchema = v.object({
  playerName: v.optional(playerNameSchema),
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80)),
  tileSetId: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
});

export const placementSchema = v.object({
  tileId: uuidSchema,
  row: bounded(0, 14),
  col: bounded(0, 14),
  letter: v.optional(letterSchema),
});

export type Placement = v.InferOutput<typeof placementSchema>;

const commandBase = { commandId: uuidSchema, version: v.pipe(integerSchema, v.minValue(0)) };

export const commandSchema = v.variant("kind", [
  v.object({ ...commandBase, kind: v.literal("start") }),
  v.object({
    ...commandBase,
    kind: v.literal("place"),
    placements: v.pipe(v.array(placementSchema), v.minLength(1), v.maxLength(7)),
  }),
  v.object({
    ...commandBase,
    kind: v.literal("vote"),
    votes: v.pipe(
      v.array(v.object({ wordId: v.pipe(v.string(), v.maxLength(32)), approve: v.boolean() })),
      v.minLength(1),
      v.maxLength(8),
    ),
  }),
  v.object({ ...commandBase, kind: v.literal("pass") }),
  v.object({
    ...commandBase,
    kind: v.literal("exchange"),
    tileIds: v.pipe(v.array(uuidSchema), v.minLength(1), v.maxLength(7)),
  }),
]);

export type GameCommand = v.InferOutput<typeof commandSchema>;

const tileEntries = { id: uuidSchema, letter: letterSchema, points: bounded(0, 20) };

export const tileSchema = v.object(tileEntries);

export const boardTileSchema = v.object({
  ...tileEntries,
  row: bounded(0, 14),
  col: bounded(0, 14),
  blank: v.boolean(),
});

export const formedWordSchema = v.object({
  id: v.string(),
  text: v.string(),
  points: finiteNumberSchema,
});

const phaseSchema = v.picklist(["waiting", "playing", "voting", "finished"]);

export const snapshotSchema = v.object({
  id: v.string(),
  title: v.string(),
  ownerId: v.string(),
  version: integerSchema,
  phase: phaseSchema,
  tileSet: tileSetSchema,
  board: v.array(boardTileSchema),
  bagCount: integerSchema,
  turnId: v.string(),
  players: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      score: finiteNumberSchema,
      tileCount: integerSchema,
    }),
  ),
  you: v.object({ id: v.string(), rack: v.array(tileSchema) }),
  pending: v.nullable(
    v.object({
      authorId: v.string(),
      placements: v.array(boardTileSchema),
      words: v.array(formedWordSchema),
      bonus: finiteNumberSchema,
      votes: v.record(v.string(), v.record(v.string(), v.boolean())),
      requiredApprovals: integerSchema,
    }),
  ),
  history: v.array(v.object({ text: v.string(), at: finiteNumberSchema })),
});

export type Snapshot = v.InferOutput<typeof snapshotSchema>;

export const roomInfoSchema = v.object({
  id: v.string(),
  title: v.string(),
  phase: phaseSchema,
  playerCount: bounded(1, 4),
});

export const roomListSchema = v.array(
  v.object({
    id: v.string(),
    title: v.string(),
    phase: phaseSchema,
    turnId: v.string(),
    version: integerSchema,
    updatedAt: integerSchema,
  }),
);

export type RoomInfo = v.InferOutput<typeof roomInfoSchema>;
