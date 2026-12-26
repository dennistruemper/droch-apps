/** Everything the farm grows, makes and gives away. */

export const animalKinds = [
  /** `coat` is the seconds a coat takes to grow back, `fleece` what a full one gives. */
  {
    id: "sheep",
    name: "Sheep",
    verb: "Shear",
    fiber: "wool",
    coat: 120,
    fleece: 4,
    strokes: 1,
    room: 12,
  },
  {
    id: "alpaca",
    name: "Alpaca",
    verb: "Shear",
    fiber: "alpaca",
    coat: 200,
    fleece: 3,
    strokes: 1,
    room: 8,
  },
  {
    id: "angora",
    name: "Angora bunny",
    verb: "Brush",
    fiber: "angora",
    coat: 270,
    fleece: 2,
    strokes: 3,
    room: 6,
  },
  {
    id: "goat",
    name: "Cashmere goat",
    verb: "Comb",
    fiber: "cashmere",
    coat: 240,
    fleece: 2,
    strokes: 2,
    room: 6,
  },
] as const;

export type AnimalKind = (typeof animalKinds)[number];

export type AnimalKindId = AnimalKind["id"];

export const fibers = [
  { id: "wool", name: "Wool" },
  { id: "alpaca", name: "Alpaca" },
  { id: "angora", name: "Angora" },
  { id: "cashmere", name: "Cashmere" },
  { id: "silk", name: "Silk" },
] as const;

export const dyes = [
  { id: "red", name: "Red" },
  { id: "yellow", name: "Yellow" },
  { id: "blue", name: "Blue" },
] as const;

export type DyeId = (typeof dyes)[number]["id"];

/** Everything a piece can be made of. */
export const materials = [...fibers, ...dyes] as const;

export type MaterialId = (typeof materials)[number]["id"];

/** What grows in the garden: `seconds` until it can be picked, `amount` per harvest. */
export const crops = [
  { id: "madder", name: "Madder", gives: "red", amount: 2, seconds: 90, from: "dye-garden" },
  { id: "weld", name: "Weld", gives: "yellow", amount: 2, seconds: 90, from: "dye-garden" },
  { id: "woad", name: "Woad", gives: "blue", amount: 2, seconds: 90, from: "dye-garden" },
  {
    id: "mulberry",
    name: "Mulberry tree",
    gives: "silk",
    amount: 2,
    seconds: 200,
    from: "cocoons",
  },
] as const satisfies readonly {
  id: string;
  name: string;
  gives: MaterialId;
  amount: number;
  seconds: number;
  /** The story step that finds it. */
  from: string;
}[];

export type CropId = (typeof crops)[number]["id"];

/** What two dyes make; the same one twice stays as it is. */
export const mixtures = [
  { id: "red", name: "Red", of: ["red", "red"], shade: "#b8403a" },
  { id: "yellow", name: "Yellow", of: ["yellow", "yellow"], shade: "#e8c045" },
  { id: "blue", name: "Blue", of: ["blue", "blue"], shade: "#4a78a8" },
  { id: "orange", name: "Orange", of: ["red", "yellow"], shade: "#dc8238" },
  { id: "purple", name: "Purple", of: ["red", "blue"], shade: "#86588f" },
  { id: "green", name: "Green", of: ["yellow", "blue"], shade: "#6f9a55" },
] as const satisfies readonly {
  id: string;
  name: string;
  of: readonly [DyeId, DyeId];
  shade: string;
}[];

export type MixtureId = (typeof mixtures)[number]["id"];

export const mixed = (first: DyeId, second: DyeId) =>
  mixtures.find(
    ({ of: [one, other] }) =>
      (one === first && other === second) || (one === second && other === first),
  )!;

export const treats = [
  { id: "clover", name: "Clover" },
  { id: "apple", name: "Apple" },
  { id: "carrot", name: "Carrot" },
] as const;

export type TreatId = (typeof treats)[number]["id"];

export type Recipe = {
  id: string;
  name: string;
  one: string;
  many: string;
  needs: Partial<Record<MaterialId, number>>;
  /** Seconds of work. */
  work: number;
  /** What a neighbour gives for one, in buttons. */
  worth: number;
  /** The story step that teaches it. */
  from: string;
  /** Only ever made one time, for the story. */
  once?: true;
};

export const recipes = [
  {
    id: "granny-square",
    name: "Granny square",
    one: "granny square",
    many: "granny squares",
    needs: { wool: 2 },
    work: 20,
    worth: 4,
    from: "scarf",
  },
  {
    id: "scarf",
    name: "Scarf",
    one: "scarf",
    many: "scarves",
    needs: { wool: 4 },
    work: 45,
    worth: 8,
    from: "scarf",
  },
  {
    id: "beanie",
    name: "Beanie",
    one: "beanie",
    many: "beanies",
    needs: { wool: 5 },
    work: 60,
    worth: 10,
    from: "neighbours",
  },
  {
    id: "sweater",
    name: "Sweater",
    one: "sweater",
    many: "sweaters",
    needs: { wool: 6, alpaca: 4 },
    work: 180,
    worth: 24,
    from: "inn-letters",
  },
  {
    id: "blanket",
    name: "Blanket",
    one: "blanket",
    many: "blankets",
    needs: { wool: 10, alpaca: 3 },
    work: 240,
    worth: 30,
    from: "inn-letters",
  },
  {
    id: "mittens",
    name: "Angora mittens",
    one: "pair of angora mittens",
    many: "pairs of angora mittens",
    needs: { wool: 2, angora: 3 },
    work: 210,
    worth: 32,
    from: "burrow",
  },
  {
    id: "socks",
    name: "Striped socks",
    one: "pair of striped socks",
    many: "pairs of striped socks",
    needs: { wool: 4, red: 1, yellow: 1, blue: 1 },
    work: 120,
    worth: 22,
    from: "river-letters",
  },
  {
    id: "shawl",
    name: "Cashmere shawl",
    one: "cashmere shawl",
    many: "cashmere shawls",
    needs: { cashmere: 4, blue: 2 },
    work: 220,
    worth: 46,
    from: "pass-letters",
  },
  {
    id: "ribbon",
    name: "Silk ribbon",
    one: "silk ribbon",
    many: "silk ribbons",
    needs: { silk: 1, red: 1 },
    work: 80,
    worth: 20,
    from: "silk-letters",
  },
  {
    id: "sixth-panel",
    name: "The sixth panel",
    one: "sixth panel",
    many: "sixth panels",
    needs: {
      wool: 8,
      alpaca: 4,
      angora: 3,
      cashmere: 3,
      silk: 3,
      red: 2,
      yellow: 2,
      blue: 2,
    },
    work: 420,
    worth: 0,
    from: "sixth",
    once: true,
  },
] as const satisfies readonly Recipe[];

export type RecipeId = (typeof recipes)[number]["id"];

export type Bundle = Partial<Record<RecipeId, number>>;

export const people = [
  { id: "pim", name: "Pim", role: "Carries the post" },
  { id: "ida", name: "Ida", role: "Teaches at the village school" },
  { id: "otto", name: "Otto", role: "Keeps the inn" },
  { id: "marta", name: "Marta", role: "Grows the best carrots in the valley" },
  { id: "twins", name: "Jo and Lu", role: "Twins, usually up a tree" },
  { id: "brandt", name: "Old Brandt", role: "Rows the ferry" },
  { id: "linnea", name: "Linnea", role: "Paints the river" },
  { id: "runa", name: "Runa", role: "Keeps the hut on the pass" },
] as const;

export type PersonId = (typeof people)[number]["id"];

/** Finds an entry whose ID comes from the same list. */
export function byId<Item extends { id: string }>(list: readonly Item[], id: Item["id"]): Item {
  return list.find((item) => item.id === id)!;
}

/** Such as "2 scarves". */
export function counted(id: RecipeId, count: number) {
  const { one, many } = byId(recipes, id);

  return `${count} ${count === 1 ? one : many}`;
}
