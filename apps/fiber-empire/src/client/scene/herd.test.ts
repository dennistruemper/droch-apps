import { expect, test } from "vitest";
import {
  course,
  createHerd,
  footprint,
  overlap,
  stubble,
  type Animal,
  type Build,
} from "./herd.ts";
import { pasture } from "./layout.ts";
import { seeded } from "./shapes.ts";

/** More than the game allows, so there is always a little room left. */
const crowd = { sheep: 24, alpaca: 16 };

const sheep: Build = {
  width: 0.5,
  length: 0.75,
  head: 1,
  headWidth: 0.18,
  reach: 1.05,
  speed: 0.52,
};

const alpaca: Build = { ...sheep, width: 0.45, head: 0.95, reach: 1.3, speed: 0.62 };

function fullHerd(seed: number) {
  const herd = createHerd(80, seeded(seed));

  for (let index = 0; index < crowd.sheep; index++) herd.add(sheep);

  for (let index = 0; index < crowd.alpaca; index++) herd.add(alpaca);

  return herd;
}

/** How deep the closest two animals reach into each other. */
function crowding(animals: readonly Animal[]) {
  const depths = animals.flatMap((animal, index) =>
    animals
      .slice(index + 1)
      .flatMap((other) =>
        footprint(animal).flatMap((one) => footprint(other).map((two) => overlap([one], [two]))),
      ),
  );

  return Math.max(...depths);
}

test("a full herd stays in the pasture, off the yarn ball and out of each other", () => {
  for (const seed of [1, 2, 3]) {
    const herd = fullHerd(seed);
    let worst = 0;
    let nearest = Infinity;
    let farthest = 0;

    for (let frame = 0; frame < 120 * 20; frame++) {
      herd.step(1 / 20);

      if (frame % 10) continue;
      worst = Math.max(worst, crowding(herd.animals));

      for (const animal of herd.animals) {
        const radius = Math.hypot(animal.x, animal.z);
        nearest = Math.min(nearest, radius);
        farthest = Math.max(farthest, radius);
      }
    }

    expect(nearest).toBeGreaterThan(pasture.inner);
    expect(farthest).toBeLessThan(pasture.outer + 0.2);

    // Fleece presses together where the pasture is packed and somebody is hungry.
    expect(worst).toBeLessThan(0.5);
  }
});

test("everyone in a full herd gets to eat, but never all at once", () => {
  const herd = fullHerd(4);
  const fed = new Set<Animal>();
  let most = 0;

  for (let frame = 0; frame < 300 * 20; frame++) {
    herd.step(1 / 20);
    const eating = herd.animals.filter(({ activity }) => activity.kind === "eat");

    for (const animal of eating) fed.add(animal);
    most = Math.max(most, eating.length);
  }

  expect(fed.size).toBe(herd.animals.length);
  expect(most).toBeLessThan(herd.animals.length / 2);
});

test("in another style an eating animal keeps its tuft at its mouth", () => {
  const herd = createHerd(20, seeded(5));
  const animal = herd.add(sheep);

  while (animal.activity.kind !== "eat") herd.step(1 / 20);
  const { tuft } = animal.activity;
  herd.refit(animal, { ...sheep, reach: 1.8 });
  expect(animal.activity).toMatchObject({ kind: "eat", tuft });
  const mouth = footprint(animal)[2]!;
  expect(Math.hypot(mouth.x - tuft.x, mouth.z - tuft.z)).toBeLessThan(0.05);
});

test("without movement nobody is left in the middle of a walk or holding a tuft", () => {
  const herd = fullHerd(6);

  for (let frame = 0; frame < 30 * 20; frame++) herd.step(1 / 20);
  herd.settle();

  const moving = herd.animals.filter(({ activity }) =>
    ["turn", "walk", "align"].includes(activity.kind),
  );

  const waiting = herd.tufts.filter(
    ({ guest }) => guest && !["lower", "eat"].includes(guest.activity.kind),
  );

  expect({ moving, waiting }).toEqual({ moving: [], waiting: [] });
});

test("the mouth is at the tuft, which shrinks while it is eaten and grows back later", () => {
  const herd = createHerd(20, seeded(5));
  const animal = herd.add(sheep);
  const bites: { missed: number; eaten: number; left: number }[] = [];

  for (let frame = 0; frame < 300 * 20; frame++) {
    const { activity } = animal;

    if (activity.kind !== "eat") {
      herd.step(1 / 20);
      continue;
    }

    const { tuft } = activity;
    const { height } = tuft;
    const mouth = footprint(animal)[2]!;
    herd.step(1 / 20);
    bites.push({
      missed: Math.hypot(mouth.x - tuft.x, mouth.z - tuft.z),
      eaten: height - tuft.height,
      left: tuft.height,
    });
  }

  expect(bites.length).toBeGreaterThan(100);
  expect(Math.max(...bites.map(({ missed }) => missed))).toBeLessThan(0.1);
  expect(Math.min(...bites.map(({ eaten }) => eaten))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...bites.map(({ eaten }) => eaten))).toBeGreaterThan(0);
  expect(Math.min(...bites.map(({ left }) => left))).toBeGreaterThanOrEqual(stubble);
  herd.remove(animal);

  for (let second = 0; second < 60; second++) herd.step(1);

  for (const tuft of herd.tufts) expect(tuft).toMatchObject({ height: 1, guest: null });
});

test("animals turn before they set off", () => {
  const herd = createHerd(20, seeded(6));
  const animal = herd.add(sheep);
  const turning: number[] = [];

  for (let frame = 0; frame < 200 * 20; frame++) {
    herd.step(1 / 20);

    if (animal.activity.kind === "turn") turning.push(animal.speed);
  }

  expect(turning.length).toBeGreaterThan(20);
  expect(Math.max(...turning)).toBe(0);
});

test("a course around the yarn ball keeps clear of it", () => {
  const at = { x: -8, z: 0.2 };
  const goal = { x: 8, z: 0 };

  for (let step = 0; step < 400 && Math.hypot(goal.x - at.x, goal.z - at.z) > 0.1; step++) {
    const heading = course(at, goal, 5);
    at.x += Math.sin(heading) * 0.05;
    at.z += Math.cos(heading) * 0.05;
    expect(Math.hypot(at.x, at.z)).toBeGreaterThan(4.95);
  }

  expect(Math.hypot(goal.x - at.x, goal.z - at.z)).toBeLessThan(0.11);
});
