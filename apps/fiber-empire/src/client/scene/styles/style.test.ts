import { Vector3 } from "three";
import { expect, test } from "vitest";
import { animalStyles } from "../../../domain/index.ts";
import { createHerd, type Animal } from "../herd.ts";
import { animalIds, characters } from "../layout.ts";
import { seeded } from "../shapes.ts";
import { loadStyle } from "./style.ts";

/** What each style calls the place that touches the grass. */
const mouths = { paper: "mouth", natural: "bite", knitted: "straw", storybook: "jaw" };

/** How high that may be; the storybook jaw turns around the middle of a big head. */
const heights = { paper: 0.2, natural: 0.2, knitted: 0.35, storybook: 0.5 };

for (const { id } of animalStyles)
  test(`${id}: every character reaches the grass it eats and can leave again`, async () => {
    const { tufts } = createHerd(4, seeded(1));
    const style = await loadStyle(id, tufts);
    const missed: string[] = [];

    for (const kind of animalIds)
      for (let character = 0; character < characters[kind]; character++) {
        const puppet = style.add(kind, character);
        const { object, build } = puppet;

        const animal: Animal = {
          x: 3,
          z: -2,
          build,
          heading: 0.7,
          speed: 0,
          turning: 0,
          activity: { kind: "eat", tuft: tufts[0]!, left: 9 },
          gaze: { yaw: 0, pitch: 0, left: 1 },
          hunger: 0,
        };

        object.position.set(animal.x, 0, animal.z);
        object.rotation.y = animal.heading;
        puppet.hold(animal);

        for (let frame = 0; frame < 90; frame++) puppet.update(animal, 1 / 30);
        style.update(1 / 30, new Vector3(0, 10, 20));
        object.updateMatrixWorld(true);

        const mouth = object
          .getObjectByName(kind === "angora" ? "mouth" : mouths[id])!
          .getWorldPosition(new Vector3());

        const ahead = Math.hypot(mouth.x - animal.x, mouth.z - animal.z);

        if (Math.abs(ahead - build.reach) > 0.3 || mouth.y < -0.05 || mouth.y > heights[id])
          missed.push(`${kind} ${character}: ${ahead - build.reach} off, ${mouth.y} high`);
        style.remove(puppet);
      }

    style.dispose();
    expect(missed).toEqual([]);
  });
