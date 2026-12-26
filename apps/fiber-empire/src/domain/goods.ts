/** Everything the farm grows, makes and gives away. */

export const animalKinds = [
  /** `coat` is the seconds a coat takes to grow back, `fleece` what a full one gives. */
  { id: "sheep", name: "Sheep", fiber: "wool", coat: 120, fleece: 4, strokes: 1, room: 12 },
  { id: "alpaca", name: "Alpaca", fiber: "alpaca", coat: 200, fleece: 3, strokes: 1, room: 8 },
  {
    id: "angora",
    name: "Angora bunny",
    fiber: "angora",
    coat: 270,
    fleece: 2,
    strokes: 3,
    room: 6,
  },
] as const;

export type AnimalKind = (typeof animalKinds)[number];

export type AnimalKindId = AnimalKind["id"];

export const fibers = [
  { id: "wool", name: "Wool" },
  { id: "alpaca", name: "Alpaca" },
  { id: "angora", name: "Angora" },
] as const;

export type FiberId = (typeof fibers)[number]["id"];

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
  needs: Partial<Record<FiberId, number>>;
  /** Seconds of work. */
  work: number;
  /** What a neighbour gives for one, in buttons. */
  worth: number;
  /** The story step that teaches it. */
  from: string;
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
