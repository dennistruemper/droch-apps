import { Vector3, type Object3D } from "three";
import { expect, test } from "vitest";
import { createWorkshop, flock, herd, type Breed } from "./workshop.ts";
import type { Animal } from "../../herd.ts";
import { createPuppet } from "./puppet.ts";

const workshop = createWorkshop();
const step = 1 / 60;
const hooves = ["hoofFL", "hoofFR", "hoofHL", "hoofHR"];

function setUp(breed: Breed) {
  const object: Object3D = workshop.make(breed);
  const puppet = createPuppet(object, breed.species, () => 0.5);

  const animal: Animal = {
    x: 0,
    z: 0,
    heading: 0.4,
    speed: 0,
    turning: 0,
    hunger: 0,
    build: puppet.build,
    gaze: { yaw: 0, pitch: 0, left: 1 },
    activity: { kind: "stand", left: 1 },
  };

  puppet.hold(animal);

  const place = (name: string) => {
    object.position.set(animal.x, 0, animal.z);
    object.rotation.y = animal.heading;
    object.updateMatrixWorld(true);

    return object.getObjectByName(name)!.getWorldPosition(new Vector3());
  };

  return { puppet, animal, place };
}

const animals = [flock[0]!, flock[2]!, flock[4]!, herd[0]!, herd[5]!];

test("feet on the ground do not slide while an animal walks and turns", () => {
  for (const breed of animals) {
    const { puppet, animal, place } = setUp(breed);
    const ankle = place("hoofFL").y;
    let last = hooves.map(place);
    let steps = 0;
    let farthest = 0;

    for (let time = 0; time < 6; time += step) {
      animal.speed = Math.min(animal.build.speed, animal.speed + step);
      animal.heading += Math.sin(time) * 0.5 * step;
      animal.x += Math.sin(animal.heading) * animal.speed * step;
      animal.z += Math.cos(animal.heading) * animal.speed * step;
      puppet.update(animal, step);
      const now = hooves.map(place);
      let standing = 0;

      for (const [index, foot] of now.entries()) {
        expect(foot.y).toBeGreaterThan(ankle - 0.01);
        const lifted = foot.y > ankle + 0.0001 || last[index]!.y > ankle + 0.0001;

        if (foot.y < ankle + 0.004) standing++;

        if (lifted) steps++;
        else {
          farthest = Math.max(
            farthest,
            Math.hypot(foot.x - last[index]!.x, foot.z - last[index]!.z),
          );
        }
      }

      expect(standing).toBeGreaterThanOrEqual(1);
      last = now;
    }

    expect(steps).toBeGreaterThan(100);
    // Only the last bit of a stretched leg may give, far less than the body moves.
    expect(farthest).toBeLessThan(animal.build.speed * step * 0.2);
  }
});

test("the lips of a grazing animal touch the ground where the herd expects them", () => {
  for (const breed of animals) {
    const { puppet, animal, place } = setUp(breed);
    animal.activity = {
      kind: "eat",
      left: 9,
      tuft: { x: 0, z: 0, height: 1, rest: 0, guest: animal },
    };

    for (let time = 0; time < 2; time += step) puppet.update(animal, step);
    const lips = place("bite");
    expect(lips.y).toBeGreaterThan(0);
    expect(lips.y).toBeLessThan(0.14 * (breed.size ?? 1));
    expect(Math.abs(Math.hypot(lips.x, lips.z) - puppet.build.reach)).toBeLessThan(0.12);
  }
});
