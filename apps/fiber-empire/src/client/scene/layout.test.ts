import { expect, test } from "vitest";
import { dealer, fixedIds, meadowRadius, pasture, shown, slots, viewDistance } from "./layout.ts";

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test("every place is on the meadow, outside the pasture and clear of its neighbours", () => {
  const places = fixedIds.flatMap((id) => slots(id).map((slot) => ({ id, ...slot })));

  for (const [index, place] of places.entries()) {
    const fromCenter = distance(place, { x: 0, z: 0 });
    expect(fromCenter).toBeGreaterThan(pasture.outer + 1);
    expect(fromCenter).toBeLessThan(meadowRadius - 2);

    for (const other of places.slice(index + 1))
      expect(distance(place, other), `${place.id} and ${other.id}`).toBeGreaterThan(1.9);
  }
});

test("the badge appears only when the farm shows fewer items than owned", () => {
  expect(shown(4, 4)).toEqual({ visible: 4, badge: null });
  expect(shown(100, 24)).toEqual({ visible: 24, badge: 100 });
});

test("the side edges of the pasture fit every screen shape", () => {
  // Folded and open iPhone Duo, a narrow phone and a wide desktop.
  for (const aspect of [466 / 300, 669 / 400, 630 / 530, 320 / 250, 390 / 390, 1072 / 850]) {
    const halfWidth = Math.tan((20 * Math.PI) / 180) * aspect * viewDistance(aspect);
    expect(halfWidth).toBeGreaterThan(pasture.outer + 4);
  }
});

test("animals are dealt at random, but none repeats before all have appeared", () => {
  const deal = dealer(["a", "b", "c", "d"], Math.random);

  for (let round = 0; round < 5; round++)
    expect(Array.from({ length: 4 }, deal).toSorted()).toEqual(["a", "b", "c", "d"]);

  const rolls = [0.99, 0.5, 0];
  const fixed = dealer(["a", "b", "c"], () => rolls.shift()!);
  expect([fixed(), fixed(), fixed()]).toEqual(["c", "b", "a"]);
});
