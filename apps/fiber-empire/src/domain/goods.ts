import { amount, same, type Localized } from "./language.ts";

/** Everything the farm grows, makes and gives away. */

export const animalKinds = [
  /** `coat` is the seconds a coat takes to grow back, `fleece` what a full one gives. */
  {
    id: "sheep",
    name: { en: "Sheep", de: "Schaf" },
    verb: { en: "Shear", de: "Scheren" },
    fiber: "wool",
    coat: 120,
    fleece: 4,
    strokes: 1,
    room: 12,
  },
  {
    id: "alpaca",
    name: { en: "Alpaca", de: "Alpaka" },
    verb: { en: "Shear", de: "Scheren" },
    fiber: "alpaca",
    coat: 200,
    fleece: 3,
    strokes: 1,
    room: 8,
  },
  {
    id: "angora",
    name: { en: "Angora bunny", de: "Angorakaninchen" },
    verb: { en: "Brush", de: "Bürsten" },
    fiber: "angora",
    coat: 270,
    fleece: 2,
    strokes: 3,
    room: 6,
  },
  {
    id: "goat",
    name: { en: "Cashmere goat", de: "Kaschmirziege" },
    verb: { en: "Comb", de: "Kämmen" },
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
  { id: "wool", name: { en: "Wool", de: "Wolle" } },
  { id: "alpaca", name: { en: "Alpaca", de: "Alpaka" } },
  { id: "angora", name: { en: "Angora", de: "Angora" } },
  { id: "cashmere", name: { en: "Cashmere", de: "Kaschmir" } },
  { id: "silk", name: { en: "Silk", de: "Seide" } },
] as const;

export const dyes = [
  { id: "red", name: { en: "Red", de: "Rot" } },
  { id: "yellow", name: { en: "Yellow", de: "Gelb" } },
  { id: "blue", name: { en: "Blue", de: "Blau" } },
] as const;

export type DyeId = (typeof dyes)[number]["id"];

/** Everything a piece can be made of. */
export const materials = [...fibers, ...dyes] as const;

export type MaterialId = (typeof materials)[number]["id"];

/** What grows in the garden: `seconds` until it can be picked, `amount` per harvest. */
export const crops = [
  {
    id: "madder",
    name: { en: "Madder", de: "Krapp" },
    gives: "red",
    amount: 2,
    seconds: 90,
    from: "dye-garden",
  },
  {
    id: "weld",
    name: { en: "Weld", de: "Wau" },
    gives: "yellow",
    amount: 2,
    seconds: 90,
    from: "dye-garden",
  },
  {
    id: "woad",
    name: { en: "Woad", de: "Waid" },
    gives: "blue",
    amount: 2,
    seconds: 90,
    from: "dye-garden",
  },
  {
    id: "mulberry",
    name: { en: "Mulberry tree", de: "Maulbeerbaum" },
    gives: "silk",
    amount: 2,
    seconds: 200,
    from: "cocoons",
  },
] as const satisfies readonly {
  id: string;
  name: Localized;
  gives: MaterialId;
  amount: number;
  seconds: number;
  /** The story step that finds it. */
  from: string;
}[];

export type CropId = (typeof crops)[number]["id"];

/** What two dyes make; the same one twice stays as it is. */
export const mixtures = [
  { id: "red", name: { en: "Red", de: "Rot" }, of: ["red", "red"], shade: "#b8403a" },
  { id: "yellow", name: { en: "Yellow", de: "Gelb" }, of: ["yellow", "yellow"], shade: "#e8c045" },
  { id: "blue", name: { en: "Blue", de: "Blau" }, of: ["blue", "blue"], shade: "#4a78a8" },
  { id: "orange", name: { en: "Orange", de: "Orange" }, of: ["red", "yellow"], shade: "#dc8238" },
  { id: "purple", name: { en: "Purple", de: "Lila" }, of: ["red", "blue"], shade: "#86588f" },
  { id: "green", name: { en: "Green", de: "Grün" }, of: ["yellow", "blue"], shade: "#6f9a55" },
] as const satisfies readonly {
  id: string;
  name: Localized;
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
  {
    id: "clover",
    name: { en: "Clover", de: "Klee" },
    served: { en: "the clover", de: "den Klee" },
  },
  {
    id: "apple",
    name: { en: "Apple", de: "Apfel" },
    served: { en: "the apple", de: "den Apfel" },
  },
  {
    id: "carrot",
    name: { en: "Carrot", de: "Karotte" },
    served: { en: "the carrot", de: "die Karotte" },
  },
] as const;

export type TreatId = (typeof treats)[number]["id"];

export type Recipe = {
  id: string;
  name: Localized;
  one: Localized;
  many: Localized;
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
    name: { en: "Granny square", de: "Häkelquadrat" },
    one: { en: "granny square", de: "Häkelquadrat" },
    many: { en: "granny squares", de: "Häkelquadrate" },
    needs: { wool: 2 },
    work: 20,
    worth: 4,
    from: "scarf",
  },
  {
    id: "scarf",
    name: { en: "Scarf", de: "Schal" },
    one: { en: "scarf", de: "Schal" },
    many: { en: "scarves", de: "Schals" },
    needs: { wool: 4 },
    work: 45,
    worth: 8,
    from: "scarf",
  },
  {
    id: "beanie",
    name: { en: "Beanie", de: "Mütze" },
    one: { en: "beanie", de: "Mütze" },
    many: { en: "beanies", de: "Mützen" },
    needs: { wool: 5 },
    work: 60,
    worth: 10,
    from: "neighbours",
  },
  {
    id: "sweater",
    name: { en: "Sweater", de: "Pullover" },
    one: { en: "sweater", de: "Pullover" },
    many: { en: "sweaters", de: "Pullover" },
    needs: { wool: 6, alpaca: 4 },
    work: 180,
    worth: 24,
    from: "inn-letters",
  },
  {
    id: "blanket",
    name: { en: "Blanket", de: "Decke" },
    one: { en: "blanket", de: "Decke" },
    many: { en: "blankets", de: "Decken" },
    needs: { wool: 10, alpaca: 3 },
    work: 240,
    worth: 30,
    from: "inn-letters",
  },
  {
    id: "mittens",
    name: { en: "Angora mittens", de: "Angorafäustlinge" },
    one: { en: "pair of angora mittens", de: "Paar Angorafäustlinge" },
    many: { en: "pairs of angora mittens", de: "Paar Angorafäustlinge" },
    needs: { wool: 2, angora: 3 },
    work: 210,
    worth: 32,
    from: "burrow",
  },
  {
    id: "socks",
    name: { en: "Striped socks", de: "Ringelsocken" },
    one: { en: "pair of striped socks", de: "Paar Ringelsocken" },
    many: { en: "pairs of striped socks", de: "Paar Ringelsocken" },
    needs: { wool: 4, red: 1, yellow: 1, blue: 1 },
    work: 120,
    worth: 22,
    from: "river-letters",
  },
  {
    id: "shawl",
    name: { en: "Cashmere shawl", de: "Kaschmirtuch" },
    one: { en: "cashmere shawl", de: "Kaschmirtuch" },
    many: { en: "cashmere shawls", de: "Kaschmirtücher" },
    needs: { cashmere: 4, blue: 2 },
    work: 220,
    worth: 46,
    from: "pass-letters",
  },
  {
    id: "ribbon",
    name: { en: "Silk ribbon", de: "Seidenband" },
    one: { en: "silk ribbon", de: "Seidenband" },
    many: { en: "silk ribbons", de: "Seidenbänder" },
    needs: { silk: 1, red: 1 },
    work: 80,
    worth: 20,
    from: "silk-letters",
  },
  {
    id: "sixth-panel",
    name: { en: "The sixth panel", de: "Das sechste Bild" },
    one: { en: "sixth panel", de: "sechstes Bild" },
    many: { en: "sixth panels", de: "sechste Bilder" },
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
  { id: "pim", name: same("Pim"), role: { en: "Carries the post", de: "Trägt die Post aus" } },
  {
    id: "ida",
    name: same("Ida"),
    role: { en: "Teaches at the village school", de: "Unterrichtet an der Dorfschule" },
  },
  { id: "otto", name: same("Otto"), role: { en: "Keeps the inn", de: "Führt das Gasthaus" } },
  {
    id: "marta",
    name: same("Marta"),
    role: { en: "Grows the best carrots in the valley", de: "Zieht die besten Karotten im Tal" },
  },
  {
    id: "twins",
    name: { en: "Jo and Lu", de: "Jo und Lu" },
    role: { en: "Twins, usually up a tree", de: "Zwillinge, meistens oben im Baum" },
  },
  {
    id: "brandt",
    name: { en: "Old Brandt", de: "Der alte Brandt" },
    role: { en: "Rows the ferry", de: "Rudert die Fähre" },
  },
  { id: "linnea", name: same("Linnea"), role: { en: "Paints the river", de: "Malt den Fluss" } },
  {
    id: "runa",
    name: same("Runa"),
    role: { en: "Keeps the hut on the pass", de: "Hütet die Hütte auf dem Pass" },
  },
] as const;

export type PersonId = (typeof people)[number]["id"];

/** Finds an entry whose ID comes from the same list. */
export function byId<Item extends { id: string }>(list: readonly Item[], id: Item["id"]): Item {
  return list.find((item) => item.id === id)!;
}

/** Such as "2 scarves". */
export function counted(id: RecipeId, count: number): Localized {
  const { one, many } = byId(recipes, id);
  const number = amount(count);
  const noun = count === 1 ? one : many;

  return { en: `${number.en} ${noun.en}`, de: `${number.de} ${noun.de}` };
}
