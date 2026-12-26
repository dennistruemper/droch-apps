import {
  animalKinds,
  byId,
  crops,
  fibers,
  materials,
  mixed,
  people,
  recipes,
  treats,
  type AnimalKindId,
  type Bundle,
  type CropId,
  type DyeId,
  type MaterialId,
  type PersonId,
  type RecipeId,
  type TreatId,
} from "./goods.ts";
import type { AnimalName } from "./animal-names.ts";
import { same, type Localized } from "./language.ts";
import { letterTemplates } from "./letters.ts";
import { newcomers, stepIndex, story, type NewcomerId } from "./story.ts";

/** The rules of the farm: pure functions from one state to the next. */

export type FarmAnimal = {
  id: number;
  kind: AnimalKindId;
  /** The English name also identifies it; `animalName` translates it. */
  name: string;
  character: number;
  likes: TreatId;
  /** Shy animals visit the pasture but do not belong to the farm yet. */
  home: boolean;
  /** 1 is ready to be shorn or brushed. */
  coat: number;
  /** Brush strokes so far; bunnies need several. */
  strokes: number;
  /** 0 to 5. Fond animals grow their coat faster, and shy ones move in at 3. */
  fondness: number;
  /** Treats it has tried, so the player can look up what it likes. */
  tried: readonly TreatId[];
};

export type HelperId = "spinning-wheel" | "barn" | "yarn-shop" | "watering-can";

export type Work = { recipe: RecipeId; left: number };

export type Letter = { id: number; template: string };

export type Farm = {
  animals: readonly FarmAnimal[];
  /** Also holds the dyes. */
  fibers: Record<MaterialId, number>;
  /** How far each plant has grown; 1 can be picked. */
  garden: Record<CropId, number>;
  goods: Record<RecipeId, number>;
  /** What neighbours pay with. */
  buttons: number;
  treats: number;
  /** Seconds towards the next treat. */
  treatGrowth: number;
  /** The first one is being worked on. */
  bench: readonly Work[];
  /** Loose wool gathered by hand; a handful makes one wool. */
  fluff: number;
  helpers: Record<HelperId, number>;
  step: string;
  /** Counts, or seconds, towards the current step. */
  progress: number;
  /** Places searched or colours mixed in the current step. */
  found: readonly string[];
  letters: readonly Letter[];
  /** Numbers letters and animals, and picks the next letter. */
  serial: number;
  helped: Record<PersonId, number>;
  made: Record<RecipeId, number>;
  tended: Record<AnimalKindId, number>;
  clicks: number;
  /** Achievements from the first version of the game. */
  keepsakes: readonly string[];
};

export const handful = 10;
export const treatRoom = 5;
export const treatSeconds = 45;
export const openLetters = 3;
export const trust = 3;
export const fondest = 5;

const zeros = <Id extends string>(list: readonly { id: Id }[]) =>
  // SAFETY: every ID of the list becomes a key.
  Object.fromEntries(list.map(({ id }) => [id, 0])) as Record<Id, number>;

const spareNames: Record<AnimalKindId, readonly AnimalName[]> = {
  sheep: [
    "Button",
    "Hazel",
    "Crumpet",
    "Moss",
    "Dumpling",
    "Juniper",
    "Waffle",
    "Olive",
    "Nutmeg",
    "Tweed",
  ],
  alpaca: ["Marquis", "Tilda", "Figaro", "Saffron", "Ginger"],
  angora: ["Dandelion", "Bobbin", "Snowdrop"],
  goat: ["Marble", "Pickles", "Domino"],
};

/** Repeatable randomness, so the rules stay pure. */
function draw(seed: number, count: number) {
  let value = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x297a2d39;
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39);

  return ((value ^ (value >>> 15)) >>> 0) % count;
}

const reached = (farm: Farm, step: string) => stepIndex(farm.step) >= stepIndex(step);

export const currentStep = (farm: Farm) => story[stepIndex(farm.step)]!;

/** Something made only once is known only in the step that asks for it. */
export const knownRecipes = (farm: Farm) =>
  recipes.filter((recipe) =>
    "once" in recipe ? farm.step === recipe.from : reached(farm, recipe.from),
  );

export const knownCrops = (farm: Farm) => crops.filter(({ from }) => reached(farm, from));

export const knownFibers = (farm: Farm) =>
  fibers.filter(
    ({ id }) =>
      farm.animals.some(({ kind, home }) => home && fiberOf(kind) === id) ||
      knownCrops(farm).some(({ gives }) => gives === id),
  );

export const fiberOf = (kind: AnimalKindId) => byId(animalKinds, kind).fiber;

export const panels = (farm: Farm) =>
  story.slice(0, stepIndex(farm.step)).flatMap(({ panel }) => panel ?? []);

/** Whether neighbours write yet. */
export const hasLetters = (farm: Farm) => reached(farm, "neighbours");

function welcome(farm: Farm, id: NewcomerId, home: boolean): Farm {
  const newcomer = newcomers[id];

  const animal: FarmAnimal = {
    ...newcomer,
    id: farm.serial,
    home,
    coat: home ? 1 : 0.6,
    strokes: 0,
    fondness: 0,
    tried: [],
  };

  return { ...farm, serial: farm.serial + 1, animals: [...farm.animals, animal] };
}

/** Seconds of work a request takes. */
const effort = (goods: Bundle) =>
  entries(goods).reduce((sum, { recipe, count }) => sum + byId(recipes, recipe).work * count, 0);

const isSmall = ({ goods }: { goods: Bundle }) => effort(goods) < 100;

/** Keeps the letter box filled with requests the player is able to answer. */
function deliverPost(farm: Farm, unwanted = ""): Farm {
  if (!hasLetters(farm)) return farm;
  const known: readonly string[] = knownRecipes(farm).map(({ id }) => id);
  let next = farm;

  while (next.letters.length < openLetters) {
    const { letters } = next;
    // Once the inn has heard of the farm, only one of the letters is a small one.
    const enough = reached(farm, "inn-letters") && letters.map(letterTemplate).some(isSmall);

    const possible = letterTemplates.filter(
      ({ id, goods }) =>
        id !== unwanted &&
        !(enough && isSmall({ goods })) &&
        letters.every(({ template }) => template !== id) &&
        Object.keys(goods).every((recipe) => known.includes(recipe)),
    );

    const { id: template } = possible[draw(next.serial, possible.length)]!;
    next = {
      ...next,
      serial: next.serial + 1,
      letters: [...letters, { id: next.serial, template }],
    };
  }

  return next;
}

function begin(farm: Farm, index: number): Farm {
  const step = story[index]!;
  let next: Farm = { ...farm, step: step.id, progress: 0, found: [] };

  for (const id of step.arrive ?? []) next = welcome(next, id, true);

  for (const id of step.shy ?? []) next = welcome(next, id, false);

  return deliverPost(next);
}

const finishStep = (farm: Farm) => begin(farm, stepIndex(farm.step) + 1);

const isHome = (farm: Farm, id: NewcomerId) =>
  farm.animals.some(({ name, home }) => home && name === newcomers[id].name);

/** How far the current step is, for steps that count something. */
export function stepProgress(farm: Farm): { done: number; of: number } | null {
  const { task } = currentStep(farm);

  switch (task.kind) {
    case "tend":
    case "help":
      return { done: Math.min(farm.progress, task.count), of: task.count };
    case "befriend":
      return {
        done: task.animals.filter((id) => isHome(farm, id)).length,
        of: task.animals.length,
      };
    case "search":
      return { done: farm.found.length, of: task.spots.length };
    case "mix":
      return { done: farm.found.length, of: task.colors.length };
    case "pick":
      return { done: Math.min(farm.progress, task.count), of: task.count };
    case "make":
      return { done: Math.min(farm.goods[task.recipe], 1), of: 1 };
    case "wait":
      return { done: Math.min(farm.progress, task.seconds), of: task.seconds };
    case "read":
    case "deliver":
    case "end":
      return null;
    default:
      return task satisfies never;
  }
}

/** Goes on with the story once a counting step is complete. */
function settle(farm: Farm): Farm {
  const progress = stepProgress(farm);

  return progress && progress.done >= progress.of ? finishStep(farm) : farm;
}

export function newFarm(keepsakes: readonly string[] = []): Farm {
  const farm: Farm = {
    animals: [],
    fibers: zeros(materials),
    // The dye garden is old and overgrown when it is found; the cocoons take their time.
    garden: { madder: 1, weld: 1, woad: 1, mulberry: 0.4 },
    goods: zeros(recipes),
    buttons: 0,
    treats: 3,
    treatGrowth: 0,
    bench: [],
    fluff: 0,
    helpers: { "spinning-wheel": 0, barn: 0, "yarn-shop": 0, "watering-can": 0 },
    step: story[0]!.id,
    progress: 0,
    found: [],
    letters: [],
    serial: 1,
    helped: zeros(people),
    made: zeros(recipes),
    tended: zeros(animalKinds),
    clicks: 0,
    keepsakes,
  };

  return begin(farm, 0);
}

const swap = (farm: Farm, animal: FarmAnimal): Farm => ({
  ...farm,
  animals: farm.animals.map((other) => (other.id === animal.id ? animal : other)),
});

/** Shears a sheep or alpaca, or gives another animal one stroke of brush or comb. */
export function tend(farm: Farm, id: number): Farm {
  const animal = farm.animals.find((other) => other.id === id);

  if (!animal?.home || animal.coat < 1) return farm;
  const { fiber, fleece, strokes } = byId(animalKinds, animal.kind);

  if (animal.strokes + 1 < strokes) return swap(farm, { ...animal, strokes: animal.strokes + 1 });
  const { task } = currentStep(farm);

  return settle({
    ...swap(farm, { ...animal, coat: 0, strokes: 0 }),
    fibers: { ...farm.fibers, [fiber]: farm.fibers[fiber] + fleece },
    tended: { ...farm.tended, [animal.kind]: farm.tended[animal.kind] + 1 },
    progress: farm.progress + (task.kind === "tend" && task.animal === animal.kind ? 1 : 0),
  });
}

/** A treat makes an animal fonder and its coat grow; the favourite one does twice as much. */
export function giveTreat(farm: Farm, id: number, treat: TreatId): Farm {
  const animal = farm.animals.find((other) => other.id === id);

  if (!animal || farm.treats < 1) return farm;
  const joy = treat === animal.likes ? 2 : 1;
  const fondness = Math.min(fondest, animal.fondness + joy);

  return settle(
    swap(
      { ...farm, treats: farm.treats - 1 },
      {
        ...animal,
        fondness,
        home: animal.home || fondness >= trust,
        coat: Math.min(1, animal.coat + joy * 0.25),
        tried: animal.tried.includes(treat) ? animal.tried : [...animal.tried, treat],
      },
    ),
  );
}

/** Picks what has grown. */
export function pick(farm: Farm, id: CropId): Farm {
  const crop = knownCrops(farm).find((other) => other.id === id);

  if (!crop || farm.garden[id] < 1) return farm;
  const { task } = currentStep(farm);
  const { gives, amount } = crop;

  return settle({
    ...farm,
    garden: { ...farm.garden, [id]: 0 },
    fibers: { ...farm.fibers, [gives]: farm.fibers[gives] + amount },
    progress: farm.progress + (task.kind === "pick" && task.crops.includes(id) ? 1 : 0),
  });
}

/** The colour the story asks for now, one after the other. */
export function wantedColor(farm: Farm) {
  const { task } = currentStep(farm);

  return task.kind === "mix" ? task.colors.find(({ id }) => !farm.found.includes(id)) : undefined;
}

export const canMix = ({ fibers: stock }: Farm, first: DyeId, second: DyeId) =>
  first === second ? stock[first] >= 2 : stock[first] >= 1 && stock[second] >= 1;

/** Mixes the colour the story asks for. A wrong mixture uses nothing up. */
export function mix(farm: Farm, first: DyeId, second: DyeId): Farm {
  const wanted = wantedColor(farm);

  if (!wanted || mixed(first, second).id !== wanted.id || !canMix(farm, first, second)) return farm;
  const stock = { ...farm.fibers };
  stock[first]--;
  stock[second]--;

  return settle({ ...farm, fibers: stock, found: [...farm.found, wanted.id] });
}

/** Three things can wait at the bench, and one more for every spinning wheel. */
export const benchRoom = (farm: Farm) => 3 + farm.helpers["spinning-wheel"];

export const workSpeed = (farm: Farm) => 1 + farm.helpers["spinning-wheel"] * 0.35;

export const canCraft = (farm: Farm, id: RecipeId) =>
  farm.bench.length < benchRoom(farm) &&
  knownRecipes(farm).some(
    (recipe) =>
      recipe.id === id &&
      !("once" in recipe && (farm.goods[id] || farm.bench.some((work) => work.recipe === id))),
  ) &&
  materials.every(({ id: material }) => farm.fibers[material] >= needed(id, material));

function needed(id: RecipeId, material: MaterialId) {
  const { needs }: { needs: Partial<Record<MaterialId, number>> } = byId(recipes, id);

  return needs[material] ?? 0;
}

export function craft(farm: Farm, id: RecipeId): Farm {
  if (!canCraft(farm, id)) return farm;
  const stock = { ...farm.fibers };

  for (const { id: material } of materials) stock[material] -= needed(id, material);

  return {
    ...farm,
    fibers: stock,
    bench: [...farm.bench, { recipe: id, left: byId(recipes, id).work }],
  };
}

/** Does so many seconds of work; what is left over goes into the next piece. */
function workOn(farm: Farm, effort: number): Farm {
  const goods = { ...farm.goods };
  const made = { ...farm.made };
  const bench = [...farm.bench];

  for (let left = effort; bench[0] && left > 0;) {
    const { recipe, left: needs } = bench[0];

    if (needs > left) {
      bench[0] = { recipe, left: needs - left };
      break;
    }

    left -= needs;
    bench.shift();
    goods[recipe]++;
    made[recipe]++;
  }

  return { ...farm, goods, made, bench };
}

/** A press on the yarn ball: lends a hand at the bench, or gathers loose wool. */
export function lendHand(farm: Farm): Farm {
  const clicked = { ...farm, clicks: farm.clicks + 1 };

  if (farm.bench.length) return settle(workOn(clicked, 1));

  return farm.fluff + 1 < handful
    ? { ...clicked, fluff: farm.fluff + 1 }
    : { ...clicked, fluff: 0, fibers: { ...farm.fibers, wool: farm.fibers.wool + 1 } };
}

const entries = (goods: Bundle) =>
  recipes.flatMap(({ id }) => (goods[id] ? [{ recipe: id, count: goods[id] }] : []));

export const canGive = (farm: Farm, goods: Bundle) =>
  entries(goods).every(({ recipe, count }) => farm.goods[recipe] >= count);

function take(farm: Farm, bundle: Bundle): Farm {
  const goods = { ...farm.goods };

  for (const { recipe, count } of entries(bundle)) goods[recipe] -= count;

  return { ...farm, goods };
}

export const letterTemplate = ({ template }: Letter) => byId(letterTemplates, template);

/** Neighbours pay fairly for what they asked for. */
export const reward = (goods: Bundle) =>
  entries(goods).reduce((sum, { recipe, count }) => sum + byId(recipes, recipe).worth * count, 0);

export function answerLetter(farm: Farm, id: number): Farm {
  const letter = farm.letters.find((other) => other.id === id);

  if (!letter) return farm;
  const { goods, from } = letterTemplate(letter);

  if (!canGive(farm, goods)) return farm;

  return settle(
    deliverPost({
      ...take(farm, goods),
      buttons: farm.buttons + reward(goods),
      helped: { ...farm.helped, [from]: farm.helped[from] + 1 },
      letters: farm.letters.filter((other) => other !== letter),
      progress: farm.progress + (currentStep(farm).task.kind === "help" ? 1 : 0),
    }),
  );
}

/** Nobody minds; another letter takes its place. */
export function passLetter(farm: Farm, id: number): Farm {
  const letter = farm.letters.find((other) => other.id === id);

  if (!letter) return farm;
  const letters = farm.letters.filter((other) => other !== letter);

  return deliverPost({ ...farm, letters }, letter.template);
}

/** Ends a step that only wants to be read. */
export const readOn = (farm: Farm) =>
  currentStep(farm).task.kind === "read" ? finishStep(farm) : farm;

export function deliver(farm: Farm): Farm {
  const { task } = currentStep(farm);

  if (task.kind !== "deliver" || !canGive(farm, task.goods)) return farm;

  return finishStep({
    ...take(farm, task.goods),
    buttons: farm.buttons + reward(task.goods),
    helped: { ...farm.helped, [task.to]: farm.helped[task.to] + 1 },
  });
}

export function search(farm: Farm, spot: string): Farm {
  const { task } = currentStep(farm);

  if (task.kind !== "search" || farm.found.includes(spot)) return farm;

  if (!task.spots.some(({ id }) => id === spot)) return farm;

  return settle({ ...farm, found: [...farm.found, spot] });
}

export type OfferId = AnimalKindId | HelperId;

export type Offer = {
  id: OfferId;
  name: Localized;
  effect: Localized;
  price: number;
  owned: number;
  room: number;
};

const stalls: readonly {
  id: OfferId;
  name: Localized;
  effect: Localized;
  price: number;
  growth: number;
  room: number;
  from: string;
}[] = [
  {
    id: "sheep",
    name: { en: "Sheep", de: "Schaf" },
    effect: { en: "Gives wool.", de: "Gibt Wolle." },
    price: 14,
    growth: 1.35,
    room: byId(animalKinds, "sheep").room,
    from: "neighbours",
  },
  {
    id: "alpaca",
    name: { en: "Alpaca", de: "Alpaka" },
    effect: { en: "Gives alpaca fiber.", de: "Gibt Alpakawolle." },
    price: 40,
    growth: 1.4,
    room: byId(animalKinds, "alpaca").room,
    from: "inn-letters",
  },
  {
    id: "angora",
    name: { en: "Angora bunny", de: "Angorakaninchen" },
    effect: { en: "Gives angora. Prefers the brush.", de: "Gibt Angora. Mag lieber die Bürste." },
    price: 70,
    growth: 1.5,
    room: byId(animalKinds, "angora").room,
    from: "mitten-letters",
  },
  {
    id: "goat",
    name: { en: "Cashmere goat", de: "Kaschmirziege" },
    effect: {
      en: "Gives cashmere. Likes to be combed.",
      de: "Gibt Kaschmir. Lässt sich gern kämmen.",
    },
    price: 90,
    growth: 1.5,
    room: byId(animalKinds, "goat").room,
    from: "pass-letters",
  },
  {
    id: "spinning-wheel",
    name: { en: "Spinning wheel", de: "Spinnrad" },
    effect: {
      en: "You craft 35% faster and can line up one more piece.",
      de: "Du werkelst 35 % schneller und kannst ein Stück mehr einplanen.",
    },
    price: 25,
    growth: 2,
    room: 4,
    from: "neighbours",
  },
  {
    id: "barn",
    name: { en: "Shearing barn", de: "Schurscheune" },
    effect: { en: "Shears sheep and alpacas for you.", de: "Schert Schafe und Alpakas für dich." },
    price: 60,
    growth: 2.2,
    room: 3,
    // Not before the player has shorn alpacas by hand, which the story counts.
    from: "inn-letters",
  },
  {
    id: "yarn-shop",
    name: { en: "Yarn shop", de: "Wollladen" },
    effect: {
      en: "Sells what you have to spare. A bigger shop gets better prices.",
      de: "Verkauft, was du übrig hast. Ein größerer Laden erzielt bessere Preise.",
    },
    price: 50,
    growth: 2,
    room: 3,
    from: "inn-letters",
  },
  {
    id: "watering-can",
    name: { en: "Watering can", de: "Gießkanne" },
    effect: {
      en: "The garden grows a third faster.",
      de: "Der Garten wächst ein Drittel schneller.",
    },
    price: 45,
    growth: 2,
    room: 3,
    from: "river-letters",
  },
];

const isAnimal = (id: OfferId): id is AnimalKindId => animalKinds.some((kind) => kind.id === id);

/** Says when the barn rests, as it looks broken to players who have plenty. */
function barnEffect(owned: number, room: number): Localized {
  const limit = Math.max(1, owned) * roomPerBarn;
  const more = limit + roomPerBarn;

  const next =
    owned > 0 && owned < room
      ? { en: ` One more barn makes it ${more}.`, de: ` Mit einer weiteren sind es ${more}.` }
      : same("");

  return {
    en: `Shears sheep and alpacas for you while you have less than ${limit} of their fiber.${next.en}`,
    de: `Schert Schafe und Alpakas für dich, solange du von ihrer Wolle weniger als ${limit} hast.${next.de}`,
  };
}

export function offers(farm: Farm): Offer[] {
  return stalls
    .filter(({ from }) => reached(farm, from))
    .map(({ id, name, effect, price, growth, room }) => {
      const owned = isAnimal(id)
        ? farm.animals.filter(({ kind }) => kind === id).length
        : farm.helpers[id];

      // Animals from the story do not make the next one dearer.
      const given = Object.values(newcomers).filter(({ kind }) => kind === id).length;
      const bought = Math.max(0, owned - given);

      return {
        id,
        name,
        effect: id === "barn" ? barnEffect(owned, room) : effect,
        owned,
        room,
        price: Math.round(price * growth ** bought),
      };
    });
}

export function buy(farm: Farm, id: OfferId): Farm {
  const offer = offers(farm).find((other) => other.id === id);

  if (!offer || offer.owned >= offer.room || farm.buttons < offer.price) return farm;
  const paid = { ...farm, buttons: farm.buttons - offer.price };

  if (!isAnimal(id)) return { ...paid, helpers: { ...farm.helpers, [id]: farm.helpers[id] + 1 } };
  const taken = new Set(farm.animals.map(({ name }) => name));

  const animal: FarmAnimal = {
    id: farm.serial,
    kind: id,
    name: spareNames[id].find((name) => !taken.has(name)) ?? offer.name.en,
    character: offer.owned,
    likes: treats[draw(farm.serial, treats.length)]!.id,
    home: true,
    coat: 0.5,
    strokes: 0,
    fondness: 0,
    tried: [],
  };

  return { ...paid, serial: farm.serial + 1, animals: [...farm.animals, animal] };
}

export const salePrice = (farm: Farm, id: RecipeId) =>
  Math.floor(byId(recipes, id).worth * (0.35 + 0.15 * farm.helpers["yarn-shop"]));

export function sell(farm: Farm, id: RecipeId): Farm {
  if (!farm.helpers["yarn-shop"] || farm.goods[id] < 1 || !salePrice(farm, id)) return farm;

  return {
    ...farm,
    buttons: farm.buttons + salePrice(farm, id),
    goods: { ...farm.goods, [id]: farm.goods[id] - 1 },
  };
}

/** Seconds until a coat has grown back completely. */
export const coatSeconds = ({ kind, fondness }: FarmAnimal) =>
  byId(animalKinds, kind).coat / (1 + fondness * 0.1);

/** Seconds until a plant can be picked again. */
export const cropSeconds = (farm: Farm, id: CropId) =>
  byId(crops, id).seconds / (1 + farm.helpers["watering-can"] / 3);

const roomPerBarn = 40;

/** Up to how much of a fiber the barn shears on its own. */
export const barnRoom = (farm: Farm) => farm.helpers.barn * roomPerBarn;

/**
 * Lets time pass, whether a moment or a week with the page closed. Everything that grows
 * has a limit, so nothing is lost by staying away and nothing has to be watched.
 */
export function advance(farm: Farm, seconds: number): Farm {
  if (!(seconds > 0)) return farm;
  const stock = { ...farm.fibers };

  const animals = farm.animals.map((animal) => {
    const grown = animal.coat + seconds / coatSeconds(animal);
    const { fiber, fleece, strokes } = byId(animalKinds, animal.kind);
    // Nobody but the player may brush a bunny or comb a goat.
    const shorn = animal.home && strokes === 1;
    const room = shorn ? Math.max(0, Math.ceil((barnRoom(farm) - stock[fiber]) / fleece)) : 0;
    const fleeces = Math.min(Math.floor(grown), room);

    if (animal.coat === 1 && !fleeces) return animal;
    stock[fiber] += fleeces * fleece;

    return { ...animal, coat: Math.min(1, grown - fleeces) };
  });

  const garden = { ...farm.garden };

  for (const { id } of knownCrops(farm))
    garden[id] = Math.min(1, garden[id] + seconds / cropSeconds(farm, id));

  const growth = farm.treatGrowth + seconds;
  const treatCount = Math.min(treatRoom, farm.treats + Math.floor(growth / treatSeconds));
  const waiting = currentStep(farm).task.kind === "wait";

  return settle(
    workOn(
      {
        ...farm,
        animals,
        fibers: stock,
        garden,
        treats: treatCount,
        treatGrowth: treatCount === treatRoom ? 0 : growth % treatSeconds,
        progress: farm.progress + (waiting ? seconds : 0),
      },
      seconds * workSpeed(farm),
    ),
  );
}
