import type { AnimalKindId } from "../../domain/index.ts";

export type AnimalId = AnimalKindId;

/** Buildings and finished crafts, which stand still. */
export type FixedId =
  | "spinning-wheel"
  | "yarn-shop"
  | "fiber-farm"
  | "granny-square"
  | "scarf"
  | "beanie"
  | "sweater"
  | "blanket"
  | "tapestry";

export type Counts = Record<FixedId, number>;

export const meadowRadius = 24;

/** Animals wander in this ring: outside the yarn ball, inside the buildings. */
export const pasture = { inner: 4.2, outer: 10.8 };

/** Every style draws the same characters in the same order, such as the ram or the baby. */
export const characters: Record<AnimalId, number> = { sheep: 7, alpaca: 6, angora: 4 };

type Arc = {
  radius: number;
  /** Degrees around the yarn ball: 0 is right, 90 is towards the camera. */
  from: number;
  to: number;
  places: number;
  /** Buildings look at the yarn ball, flat crafts towards the first camera view. */
  facing: "in" | "front";
  badgeHeight: number;
};

const arcs: Record<FixedId, Arc> = {
  "yarn-shop": { radius: 15, from: 186, to: 232, places: 4, facing: "in", badgeHeight: 5.2 },
  "fiber-farm": { radius: 18, from: 245, to: 295, places: 4, facing: "in", badgeHeight: 6.6 },
  "spinning-wheel": {
    radius: 13,
    from: 142,
    to: 176,
    places: 4,
    facing: "front",
    badgeHeight: 3.4,
  },
  "granny-square": {
    radius: 12.5,
    from: 104,
    to: 130,
    places: 3,
    facing: "front",
    badgeHeight: 2.8,
  },
  scarf: { radius: 12.5, from: 77, to: 95, places: 3, facing: "front", badgeHeight: 2.8 },
  beanie: { radius: 12.5, from: 50, to: 68, places: 3, facing: "front", badgeHeight: 2.6 },
  sweater: { radius: 12.5, from: 14, to: 41, places: 3, facing: "front", badgeHeight: 3.2 },
  blanket: { radius: 15.8, from: 100, to: 130, places: 3, facing: "front", badgeHeight: 1.8 },
  tapestry: { radius: 16, from: 12, to: 44, places: 3, facing: "front", badgeHeight: 4.4 },
};

export type Slot = { x: number; z: number; rotation: number };

function onArc(arc: Arc, degrees: number): Slot {
  const angle = (degrees * Math.PI) / 180;
  const x = Math.cos(angle) * arc.radius;
  const z = Math.sin(angle) * arc.radius;

  // Models look along +z at rotation 0.
  return { x, z, rotation: arc.facing === "in" ? Math.atan2(-x, -z) : Math.atan2(x, z) * 0.3 };
}

export function slots(id: FixedId): Slot[] {
  const arc = arcs[id];

  return Array.from({ length: arc.places }, (_, index) =>
    onArc(arc, arc.from + ((arc.to - arc.from) * index) / (arc.places - 1)),
  );
}

export function badgePlace(id: FixedId) {
  const arc = arcs[id];
  const { x, z } = onArc(arc, (arc.from + arc.to) / 2);

  return { x, y: arc.badgeHeight, z };
}

export const fixedIds: readonly FixedId[] = [
  "spinning-wheel",
  "yarn-shop",
  "fiber-farm",
  "granny-square",
  "scarf",
  "beanie",
  "sweater",
  "blanket",
  "tapestry",
];

export const animalIds: readonly AnimalId[] = ["sheep", "alpaca", "angora"];

/** Where something may be found when the story asks the player to look around. */
export const spotPlaces: Record<string, { x: number; z: number }> = {
  trees: { x: -14.5, z: -9.5 },
  "far-side": { x: 5.2, z: -13.6 },
  "yarn-ball": { x: 2.2, z: 5.2 },
  flowers: { x: 13.4, z: 5 },
};

/** Camera distance at which the farm fills a view of this shape. */
export function viewDistance(aspect: number) {
  return Math.min(58, Math.max(42, 54 / aspect));
}

/** How many of an item the farm shows, and the total to print when that is fewer. */
export function shown(count: number, limit: number) {
  return { visible: Math.min(count, limit), badge: count > limit ? count : null };
}

/**
 * Deals items in random order like a shuffled deck: every item appears once before any
 * returns, so even a small herd looks mixed.
 */
export function dealer<Item>(items: readonly Item[], random: () => number): () => Item {
  let deck: Item[] = [];

  return () => {
    if (!deck.length) deck = [...items];

    return deck.splice(Math.floor(random() * deck.length), 1)[0]!;
  };
}
