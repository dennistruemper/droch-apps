import { Group } from "three";
import { createCrowd } from "../crowd.ts";
import type { CreateStyle } from "../style.ts";
import { buildCast, freeShapes } from "../workshop.ts";
import { flock, herd, illustrated, toon } from "./animals.ts";
import { createGrass } from "./grass.ts";
import { createPuppet } from "./puppet.ts";

/** Outlined animals with big faces, like the pictures in the shop. */
export const createStyle: CreateStyle = async (tufts) => {
  const cast = await buildCast({
    sheep: flock.map((look) => () => illustrated(look)),
    alpaca: herd.map((look) => () => illustrated(look)),
  });

  const crowd = createCrowd(toon);
  const grass = createGrass(tufts);
  const root = new Group();
  root.add(crowd.batch, grass.mesh);

  return {
    root,
    add(id, character) {
      const puppet = createPuppet(cast[id][character]!.clone(), id, Math.random);
      crowd.add(puppet.object);

      return puppet;
    },
    remove: ({ object }) => crowd.remove(object),
    update() {
      crowd.update();
      grass.update();
    },
    dispose() {
      crowd.dispose();
      freeShapes(root);
      grass.mesh.material.dispose();

      for (const model of [...cast.sheep, ...cast.alpaca]) freeShapes(model);
    },
  };
};
