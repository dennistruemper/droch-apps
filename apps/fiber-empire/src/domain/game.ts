import {
  achievements,
  costGrowth,
  producers,
  projects,
  upgrades,
  type Goal,
  type ProducerId,
  type ProjectId,
  type Upgrade,
} from "./catalog.ts";

export type Game = {
  fiber: number;
  stitches: number;
  producers: Record<ProducerId, number>;
  projects: Record<ProjectId, number>;
  upgrades: readonly string[];
  achievements: readonly string[];
  totalFiber: number;
  totalStitches: number;
  clicks: number;
};

export function newGame(): Game {
  return {
    fiber: 0,
    stitches: 0,
    producers: {
      sheep: 0,
      alpaca: 0,
      "spinning-wheel": 0,
      "yarn-shop": 0,
      "fiber-farm": 0,
      "fiber-mill": 0,
    },
    projects: { "granny-square": 0, scarf: 0, beanie: 0, sweater: 0, blanket: 0, tapestry: 0 },
    upgrades: [],
    achievements: [],
    totalFiber: 0,
    totalStitches: 0,
    clicks: 0,
  };
}

/** The price of the next item when `owned` are already there. */
export function price(item: { baseCost: number }, owned: number) {
  return item.baseCost * costGrowth ** owned;
}

function multiplier(game: Game, targets: readonly Upgrade["target"][]) {
  // Every achievement adds one percent to clicks and production.
  let factor = 1 + game.achievements.length * 0.01;

  for (const upgrade of upgrades)
    if (targets.includes(upgrade.target) && game.upgrades.includes(upgrade.id))
      factor *= upgrade.factor;

  return factor;
}

export function fiberPerClick(game: Game) {
  return multiplier(game, ["click"]);
}

export function fiberPerSecond(game: Game) {
  const base = producers.reduce((sum, item) => sum + item.baseOutput * game.producers[item.id], 0);

  return base * multiplier(game, ["fiber", "all"]);
}

export function stitchesPerSecond(game: Game) {
  const base = projects.reduce((sum, item) => sum + item.baseOutput * game.projects[item.id], 0);

  return base * multiplier(game, ["stitches", "all"]);
}

function goalValue(goal: Goal, game: Game) {
  switch (goal.kind) {
    case "total-fiber":
      return game.totalFiber;
    case "total-stitches":
      return game.totalStitches;
    case "clicks":
      return game.clicks;
    case "producer":
      return game.producers[goal.item];
    case "project":
      return game.projects[goal.item];
    case "producer-types":
      return Object.values(game.producers).filter((count) => count > 0).length;
    case "project-types":
      return Object.values(game.projects).filter((count) => count > 0).length;
  }
}

export function goalProgress(goal: Goal, game: Game) {
  return { current: Math.min(goalValue(goal, game), goal.target), target: goal.target };
}

const plurals: Record<ProducerId | ProjectId, string> = {
  sheep: "sheep",
  alpaca: "alpacas",
  "spinning-wheel": "spinning wheels",
  "yarn-shop": "yarn shops",
  "fiber-farm": "fiber farms",
  "fiber-mill": "fiber mills",
  "granny-square": "granny squares",
  scarf: "scarves",
  beanie: "beanies",
  sweater: "sweaters",
  blanket: "blankets",
  tapestry: "tapestries",
};

/** What a locked achievement asks for, without revealing its name. */
export function goalHint(goal: Goal) {
  switch (goal.kind) {
    case "total-fiber":
      return "Gather more fiber…";
    case "total-stitches":
      return "Keep crafting stitches…";
    case "clicks":
      return "Keep clicking!";
    case "producer":
      return `Get more ${plurals[goal.item]}…`;
    case "project":
      return `Craft more ${plurals[goal.item]}…`;
    case "producer-types":
      return "Diversify your producers…";
    case "project-types":
      return "Try new craft projects…";
  }
}

/** Adds every achievement whose goal is reached. Unlocked ones are never lost. */
function unlock(game: Game): Game {
  const reached = achievements.filter(
    ({ id, goal }) => !game.achievements.includes(id) && goalValue(goal, game) >= goal.target,
  );

  return reached.length
    ? { ...game, achievements: [...game.achievements, ...reached.map(({ id }) => id)] }
    : game;
}

export function gather(game: Game): Game {
  const gained = fiberPerClick(game);

  return unlock({
    ...game,
    fiber: game.fiber + gained,
    totalFiber: game.totalFiber + gained,
    clicks: game.clicks + 1,
  });
}

/** Passive production over a span of time. */
export function advance(game: Game, seconds: number): Game {
  if (!(seconds > 0)) return game;
  const fiber = fiberPerSecond(game) * seconds;
  const stitches = stitchesPerSecond(game) * seconds;

  if (fiber === 0 && stitches === 0) return game;

  return unlock({
    ...game,
    fiber: game.fiber + fiber,
    stitches: game.stitches + stitches,
    totalFiber: game.totalFiber + fiber,
    totalStitches: game.totalStitches + stitches,
  });
}

/** Purchases return the same game when it cannot pay. */
export function buyProducer(game: Game, id: ProducerId): Game {
  const owned = game.producers[id];

  const cost = price(
    producers.find((item) => item.id === id)!,
    owned,
  );

  if (game.fiber < cost) return game;

  return unlock({
    ...game,
    fiber: game.fiber - cost,
    producers: { ...game.producers, [id]: owned + 1 },
  });
}

export function buyProject(game: Game, id: ProjectId): Game {
  const owned = game.projects[id];

  const cost = price(
    projects.find((item) => item.id === id)!,
    owned,
  );

  if (game.fiber < cost) return game;

  return unlock({
    ...game,
    fiber: game.fiber - cost,
    projects: { ...game.projects, [id]: owned + 1 },
  });
}

export function buyUpgrade(game: Game, id: string): Game {
  const upgrade = upgrades.find((item) => item.id === id);

  if (!upgrade || game.upgrades.includes(id) || game.stitches < upgrade.cost) return game;

  return {
    ...game,
    stitches: game.stitches - upgrade.cost,
    upgrades: [...game.upgrades, id],
  };
}
