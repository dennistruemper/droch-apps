import { describe, expect, test } from "vitest";
import { letterTemplates } from "./letters.ts";
import {
  advance,
  animalKinds,
  animalName,
  answerLetter,
  benchRoom,
  buy,
  byId,
  canCraft,
  canGive,
  craft,
  currentStep,
  deliver,
  giveTreat,
  knownCrops,
  knownRecipes,
  lendHand,
  letterTemplate,
  materials,
  mix,
  mixtures,
  newFarm,
  offers,
  panels,
  passLetter,
  pick,
  readOn,
  readSave,
  recipes,
  search,
  sell,
  stepIndex,
  story,
  tapestrySize,
  tend,
  treatRoom,
  wantedColor,
  workSpeed,
  writeSave,
  type Bundle,
  type Farm,
} from "./index.ts";

/** Makes whatever is still missing, from the most wanted piece on. */
function craftFor(farm: Farm, goods: Bundle) {
  let next = farm;

  for (const { id } of recipes) {
    const planned = next.bench.filter(({ recipe }) => recipe === id).length;

    for (let count = next.goods[id] + planned; count < (goods[id] ?? 0); count++)
      next = craft(next, id);
  }

  return next;
}

/** A patient player who looks at the farm every few seconds and never clicks the ball. */
function glance(farm: Farm): Farm {
  let next = farm;

  for (const { id, kind } of farm.animals)
    for (let stroke = 0; stroke < byId(animalKinds, kind).strokes; stroke++) next = tend(next, id);

  const { task } = currentStep(next);

  if (task.kind === "read") return readOn(next);

  if (task.kind === "search") return search(next, task.spots[next.found.length]!.id);

  if (task.kind === "befriend") {
    const shy = next.animals.find(({ home }) => !home);

    if (shy) next = giveTreat(next, shy.id, shy.likes);
  }

  for (const { id } of knownCrops(next)) next = pick(next, id);

  const wanted = wantedColor(next);

  if (wanted) {
    const [first, second] = mixtures.find(({ id }) => id === wanted.id)!.of;
    next = mix(next, first, second);
  }

  if (task.kind === "make") next = craft(next, task.recipe);

  if (task.kind === "deliver") next = deliver(craftFor(next, task.goods));

  if (task.kind === "help") {
    for (const letter of next.letters) next = answerLetter(next, letter.id);

    const cheapest = next.letters.toSorted(
      (a, b) => size(letterTemplate(a).goods) - size(letterTemplate(b).goods),
    )[0];

    if (cheapest) next = craftFor(next, letterTemplate(cheapest).goods);
  }

  for (const offer of offers(next)) if (offer.id !== "yarn-shop") next = buy(next, offer.id);

  return next;
}

const size = (goods: Bundle) =>
  recipes.reduce((sum, { id, work }) => sum + (goods[id] ?? 0) * work, 0);

function playUntil(step: string, limit = 6 * 3600) {
  let farm = newFarm();
  let seconds = 0;

  while (farm.step !== step) {
    if (seconds > limit) throw new Error(`Stuck at ${farm.step} on the way to ${step}`);
    farm = advance(glance(farm), 5);
    seconds += 5;
  }

  return { farm, seconds };
}

describe("story", () => {
  test("can be finished without the yarn ball at a relaxed pace", () => {
    const { farm, seconds } = playUntil(story.at(-1)!.id);
    expect(panels(farm)).toHaveLength(tapestrySize);
    expect(seconds).toBeGreaterThan(70 * 60);
    expect(seconds).toBeLessThan(150 * 60);
  });

  test("only ever asks for what the player has learned to make", () => {
    for (const { id, task } of story) {
      if (task.kind !== "deliver") continue;
      const known: readonly string[] = knownRecipes({ ...newFarm(), step: id }).map((r) => r.id);
      expect(known).toEqual(expect.arrayContaining(Object.keys(task.goods)));
    }

    const known: readonly string[] = recipes.map(({ id }) => id);

    for (const { goods } of letterTemplates)
      expect(known).toEqual(expect.arrayContaining(Object.keys(goods)));

    for (const { from } of recipes) expect(stepIndex(from)).toBeGreaterThanOrEqual(0);
  });

  test("a task cannot be skipped", () => {
    const start = readOn(newFarm());
    expect(start.step).toBe("biscuit");
    expect(readOn(start)).toBe(start);
    expect(deliver(start)).toBe(start);
    expect(search(start, "trees")).toBe(start);
  });

  test("each place is found once", () => {
    const farm = { ...newFarm(), step: "tracks" };
    const once = search(farm, "trees");
    expect(once.found).toEqual(["trees"]);
    expect(search(once, "trees")).toBe(once);
    expect(search(once, "moon")).toBe(once);
  });
});

describe("animals", () => {
  test("give their fleece only when the coat is full", () => {
    const farm = readOn(newFarm());
    const { id } = farm.animals[0]!;
    const shorn = tend(farm, id);
    expect(shorn.fibers.wool).toBe(4);
    expect(tend(shorn, id)).toBe(shorn);
    expect(tend(advance(shorn, 119), id).fibers.wool).toBe(4);
    expect(tend(advance(shorn, 120), id).fibers.wool).toBe(8);
  });

  test("a bunny needs three strokes of the brush", () => {
    const { farm } = playUntil("puff");
    const puff = farm.animals.find(({ kind }) => kind === "angora")!;
    const twice = tend(tend(farm, puff.id), puff.id);
    expect(twice.fibers.angora).toBe(0);
    expect(tend(twice, puff.id).fibers.angora).toBe(2);
  });

  test("a shy animal moves in once it trusts the player, and sooner for its favourite", () => {
    const { farm } = playUntil("manners");
    const shy = farm.animals.find(({ name }) => name === "Duchess")!;
    const well = { ...farm, treats: 5 };
    expect(tend(well, shy.id)).toBe(well);

    const home = (state: Farm) => state.animals.find(({ id }) => id === shy.id)!.home;
    const favourite = giveTreat(giveTreat(well, shy.id, "apple"), shy.id, "apple");
    expect(home(favourite)).toBe(true);
    const wrong = giveTreat(giveTreat(well, shy.id, "carrot"), shy.id, "clover");
    expect(home(wrong)).toBe(false);
    expect(home(giveTreat(wrong, shy.id, "carrot"))).toBe(true);
    expect(giveTreat({ ...well, treats: 0 }, shy.id, "apple").treats).toBe(0);
  });
});

describe("time away", () => {
  const rested = () => {
    const { farm } = playUntil("inn-letters");

    return {
      ...farm,
      fibers: { ...newFarm().fibers, wool: 40, alpaca: 20, angora: 0 },
      bench: [],
      buttons: 1_000,
    };
  };

  test("fills coats, treats and the bench, and then stops", () => {
    const busy = craft(craft(rested(), "scarf"), "sweater");
    const week = advance(busy, 7 * 86_400);
    expect(week.animals.every(({ coat }) => coat === 1)).toBe(true);
    expect(week.treats).toBe(treatRoom);
    expect(week.bench).toEqual([]);
    expect(week.goods.scarf - busy.goods.scarf).toBe(1);
    expect(week.goods.sweater - busy.goods.sweater).toBe(1);
    expect(advance(week, 7 * 86_400)).toEqual(week);
  });

  test("comes to the same in one step as in many", () => {
    const start = buy(craft(craft(rested(), "scarf"), "blanket"), "barn");
    let many = start;

    for (let index = 0; index < 1_000; index++) many = advance(many, 0.25);
    const one = advance(start, 250);
    expect(many.goods).toEqual(one.goods);
    expect(many.treats).toBe(one.treats);
    expect(many.fibers).toEqual(one.fibers);
  });

  test("lets the barn work only up to its room", () => {
    const farm = { ...buy(rested(), "barn"), fibers: { ...newFarm().fibers } };
    const week = advance(farm, 7 * 86_400);
    expect(week.fibers.wool).toBeGreaterThanOrEqual(40);
    expect(week.fibers.wool).toBeLessThan(44);
    expect(week.fibers.angora).toBe(0);
    // Wool above the limit is never taken away.
    expect(advance({ ...farm, fibers: { ...farm.fibers, wool: 90 } }, 600).fibers.wool).toBe(90);
  });

  test("says up to which amount the barn shears", () => {
    const effect = (barn: number) =>
      offers({ ...rested(), helpers: { ...newFarm().helpers, barn } }).find(
        ({ id }) => id === "barn",
      )!.effect.en;

    const shears = "Shears sheep and alpacas for you while you have less than";
    expect(effect(0)).toBe(`${shears} 40 of their fiber.`);
    expect(effect(1)).toBe(`${shears} 40 of their fiber. One more barn makes it 80.`);
    expect(effect(3)).toBe(`${shears} 120 of their fiber.`);
  });

  test("ignores a clock that runs backwards", () => {
    const farm = newFarm();
    expect(advance(farm, -5)).toBe(farm);
    expect(advance(farm, Number.NaN)).toBe(farm);
  });
});

describe("the garden and its colours", () => {
  const found = () => ({ ...newFarm(), step: "dye-garden" });

  test("a plant is picked when it is grown, and only after it was found", () => {
    expect(pick(newFarm(), "weld").fibers.yellow).toBe(0);
    const picked = pick(found(), "weld");
    expect(picked.fibers.yellow).toBe(2);
    expect(pick(picked, "weld")).toBe(picked);
    expect(pick(advance(picked, 90), "weld").fibers.yellow).toBe(4);
    expect(pick(picked, "mulberry")).toBe(picked);
  });

  test("a wrong mixture uses nothing up, a right one counts once", () => {
    const farm = {
      ...found(),
      step: "mixing",
      fibers: { ...newFarm().fibers, yellow: 2, blue: 1 },
    };

    expect(wantedColor(farm)?.id).toBe("green");
    expect(mix(farm, "yellow", "yellow")).toBe(farm);
    const green = mix(farm, "blue", "yellow");
    expect(green.fibers).toMatchObject({ yellow: 1, blue: 0 });
    expect(wantedColor(green)?.id).toBe("orange");
    // There is no red to mix with.
    expect(mix(green, "red", "yellow")).toBe(green);
  });

  test("the sixth panel is made only once, also when the player works along", () => {
    const { farm } = playUntil("sixth");
    const rich: Farm = { ...farm, bench: [], fibers: { ...farm.fibers } };

    for (const { id } of materials) rich.fibers[id] = 99;
    const working = craft(rich, "sixth-panel");
    expect(craft(working, "sixth-panel")).toBe(working);
    let done = advance(working, 419 / workSpeed(working));

    for (let press = 0; press < 3; press++) done = lendHand(done);
    expect(done.step).toBe("knock");
    expect(canCraft(done, "sixth-panel")).toBe(false);
  });
});

describe("crafting and neighbours", () => {
  const stocked = () => {
    const { farm } = playUntil("satchel");

    return { ...farm, bench: [], fibers: { ...newFarm().fibers, wool: 100 } };
  };

  test("a piece needs its material, a known pattern and room at the bench", () => {
    let farm: Farm = stocked();
    expect(canCraft(farm, "sweater")).toBe(false);
    expect(craft({ ...farm, fibers: { ...farm.fibers, wool: 3 } }, "scarf").bench).toEqual([]);

    for (let index = 0; index < 20; index++) farm = craft(farm, "scarf");
    expect(farm.bench).toHaveLength(benchRoom(farm));
    expect(farm.fibers.wool).toBe(100 - 4 * benchRoom(farm));
  });

  test("the yarn ball speeds up a piece, or gathers wool when the bench is empty", () => {
    const farm = stocked();
    const helped = lendHand(craft(farm, "scarf"));
    expect(helped.bench[0]!.left).toBe(44);
    let gathered: Farm = { ...farm, fluff: 0 };

    for (let index = 0; index < 10; index++) gathered = lendHand(gathered);
    expect(gathered.fibers.wool).toBe(101);
  });

  test("a letter is paid once, needs its goods, and three always wait", () => {
    const farm = stocked();
    const letter = farm.letters[0]!;
    const { goods } = letterTemplate(letter);
    const poor = { ...farm, goods: { ...newFarm().goods } };
    expect(canGive(poor, goods)).toBe(false);
    expect(answerLetter(poor, letter.id)).toBe(poor);

    const full = { ...farm, goods: { ...farm.goods, "granny-square": 9, scarf: 9, beanie: 9 } };
    const answered = answerLetter(full, letter.id);
    expect(answered.buttons).toBeGreaterThan(full.buttons);
    expect(answered.letters).toHaveLength(3);
    expect(answerLetter(answered, letter.id)).toBe(answered);
  });

  test("a letter that was passed on does not come straight back", () => {
    let farm: Farm = stocked();

    for (let index = 0; index < 50; index++) {
      const { id, template } = farm.letters[index % 3]!;
      farm = passLetter(farm, id);
      expect(farm.letters).toHaveLength(3);
      expect(farm.letters.map((letter) => letter.template)).not.toContain(template);
    }
  });

  test("the shop sells only what is there, for less than a neighbour gives", () => {
    const { farm } = playUntil("inn-letters");
    const rich = { ...farm, buttons: 10_000, goods: { ...farm.goods, scarf: 1 } };
    expect(sell(rich, "scarf")).toBe(rich);
    const shop = buy(buy(buy(rich, "yarn-shop"), "yarn-shop"), "yarn-shop");
    const sold = sell(shop, "scarf");
    expect(sold.buttons - shop.buttons).toBe(6);
    expect(sell(sold, "scarf")).toBe(sold);
  });

  test("the pasture has room for so many animals, each with its own name", () => {
    let farm: Farm = { ...stocked(), buttons: 1e9 };

    for (let index = 0; index < 30; index++) farm = buy(farm, "sheep");
    expect(farm.animals).toHaveLength(12);
    expect(new Set(farm.animals.map(({ name }) => name)).size).toBe(12);
  });
});

describe("saved games", () => {
  test("a played farm survives JSON", () => {
    const { farm } = playUntil("mitten-letters");
    expect(readSave(JSON.parse(JSON.stringify(writeSave(farm, 5))))).toEqual({ savedAt: 5, farm });
  });

  test("the first version starts the story and keeps its achievements", () => {
    const game = { fiber: 12, achievements: ["shepherd", "first-fiber"], producers: { sheep: 9 } };
    const { farm, savedAt } = readSave({ version: 1, game });
    expect(savedAt).toBeNull();
    expect(farm).toEqual(newFarm(["shepherd", "first-fiber"]));
  });

  test("a save from before the garden goes on without a loss", () => {
    const { farm } = playUntil("evening");
    const { wool, alpaca, angora } = farm.fibers;
    const { "spinning-wheel": wheels, barn, "yarn-shop": shops } = farm.helpers;
    const { garden: _, ...rest } = farm;

    const older = {
      ...rest,
      fibers: { wool, alpaca, angora },
      helpers: { "spinning-wheel": wheels, barn, "yarn-shop": shops },
    };

    expect(readSave({ version: 2, savedAt: 1, farm: older }).farm).toEqual(farm);
  });

  test("hold the same animal names in every language", () => {
    const farm = buy({ ...newFarm(), step: "neighbours", buttons: 100 }, "sheep");
    const { animals } = readSave(JSON.parse(JSON.stringify(writeSave(farm, 5)))).farm;
    expect(animals.map(({ name }) => name)).toEqual(["Button"]);
    expect(animals.map(animalName)).toEqual([{ en: "Button", de: "Knopf" }]);
    // A name this version does not know is shown as it is.
    expect(animalName({ name: "constructor" })).toEqual({ en: "constructor", de: "constructor" });
  });

  test("impossible values are refused", () => {
    const saved = (change: Record<string, unknown>) => () =>
      readSave({ version: 2, savedAt: 1, farm: { ...newFarm(), ...change } });

    expect(saved({})).not.toThrow();
    expect(saved({ buttons: -1 })).toThrow("Expected >=0");
    expect(saved({ step: "moon" })).toThrow("moon");
    expect(saved({ treats: 99 })).toThrow("Expected <=5");
    expect(saved({ letters: [{ id: 1, template: "spam" }] })).toThrow("spam");
    expect(() => readSave({ version: 3 })).toThrow("Expected (2 | 1)");
  });
});
