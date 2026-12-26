import * as v from "valibot";
import { describe, expect, test } from "vitest";
import {
  achievements,
  advance,
  buyProducer,
  buyProject,
  buyUpgrade,
  fiberPerClick,
  fiberPerSecond,
  formatNumber,
  gather,
  newGame,
  price,
  savedSchema,
  stitchesPerSecond,
  upgrades,
  type Game,
} from "./index.ts";

const rich = (): Game => ({ ...newGame(), fiber: 1e12, stitches: 1e12 });

describe("economy", () => {
  test("prices grow by 15 percent per owned item", () => {
    expect(price({ baseCost: 15 }, 0)).toBe(15);
    expect(price({ baseCost: 15 }, 4)).toBeCloseTo(26.235, 3);
  });

  test("a purchase needs its full price and never leaves a debt", () => {
    const short = { ...newGame(), fiber: 14.99 };
    expect(buyProducer(short, "sheep")).toBe(short);
    expect(buyProject(short, "granny-square")).toBe(short);
    expect(buyUpgrade(short, "sharp-shears")).toBe(short);

    const bought = buyProducer({ ...newGame(), fiber: 15 }, "sheep");
    expect(bought.fiber).toBe(0);
    expect(bought.producers.sheep).toBe(1);
  });

  test("an upgrade can be bought only once", () => {
    const once = buyUpgrade(rich(), "sharp-shears");
    expect(buyUpgrade(once, "sharp-shears")).toBe(once);
    expect(buyUpgrade(once, "unknown")).toBe(once);
  });

  test("upgrades for all production leave clicks unchanged", () => {
    const game: Game = {
      ...newGame(),
      producers: { ...newGame().producers, sheep: 10 },
      projects: { ...newGame().projects, scarf: 3 },
    };

    const boosted = { ...game, upgrades: ["golden-needles", "sharp-shears", "premium-feed"] };
    expect(fiberPerClick(boosted)).toBe(2);
    expect(fiberPerSecond(boosted)).toBeCloseTo(3);
    expect(stitchesPerSecond(boosted)).toBeCloseTo(4.5);
  });

  test("production follows elapsed time and ignores a clock that runs backwards", () => {
    const game = { ...newGame(), producers: { ...newGame().producers, sheep: 10 } };
    expect(advance(game, 5).fiber).toBeCloseTo(5);
    expect(advance(game, 5).totalFiber).toBeCloseTo(5);
    expect(advance(game, -5)).toBe(game);
    expect(advance(game, Number.NaN)).toBe(game);
  });
});

describe("achievements", () => {
  test("unlock on the action that reaches the goal and add one percent each", () => {
    const first = gather(newGame());
    expect(first.achievements).toEqual(["first-fiber"]);
    expect(fiberPerClick(first)).toBeCloseTo(1.01);
  });

  test("stay unlocked after the fiber is spent", () => {
    const bought = buyProducer(rich(), "sheep");
    expect(bought.achievements).toContain("first-flock");
    expect(gather(bought).achievements.filter((id) => id === "first-flock")).toHaveLength(1);
  });

  test("count different kinds, not items", () => {
    let game = rich();

    for (let index = 0; index < 3; index++) game = buyProducer(game, "sheep");
    expect(game.achievements).not.toContain("diversified");
    game = buyProducer(buyProducer(game, "alpaca"), "spinning-wheel");
    expect(game.achievements).toContain("diversified");
  });

  test("have unique IDs across the catalog", () => {
    for (const list of [achievements, upgrades])
      expect(new Set(list.map(({ id }) => id)).size).toBe(list.length);
  });
});

test("numbers use short suffixes", () => {
  expect(
    [0, 0.1, 18.24, 143.4, 1500, 75_000, 150_000, 2_345_678, 4e8, 1e12, 1.5e15].map(formatNumber),
  ).toEqual(["0", "0.1", "18.2", "143", "1.5K", "75K", "150K", "2.35M", "400M", "1T", "1.5Qa"]);
});

describe("saved games", () => {
  const parse = (game: unknown) => v.safeParse(savedSchema, { version: 1, game }).success;

  test("a played game survives JSON", () => {
    const game = buyUpgrade(buyProject(buyProducer(rich(), "sheep"), "scarf"), "sharp-shears");
    const saved = v.parse(savedSchema, JSON.parse(JSON.stringify({ version: 1, game })));
    expect<Game>(saved.game).toEqual(game);
  });

  test("reject impossible values", () => {
    expect(parse(newGame())).toBe(true);
    expect(parse({ ...newGame(), fiber: -1 })).toBe(false);
    expect(parse({ ...newGame(), fiber: null })).toBe(false);
    expect(parse({ ...newGame(), producers: { sheep: 1 } })).toBe(false);
    expect(parse({ ...newGame(), clicks: 1.5 })).toBe(false);
    expect(parse({ ...newGame(), upgrades: ["cheat"] })).toBe(false);
    expect(parse({ ...newGame(), achievements: ["shepherd", "shepherd"] })).toBe(false);
  });
});
