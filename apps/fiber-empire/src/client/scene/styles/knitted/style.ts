import { Group } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { CreateStyle } from "../style.ts";
import { buildCast, freeShapes, freeSkeletons } from "../workshop.ts";
import { createGrass } from "./grass.ts";
import { createPuppet } from "./puppet.ts";
import { alpaca, flock, pack, sheep } from "./toys.ts";
import { yarnMaterial } from "./yarn.ts";

/** Toys made of yarn. */
export const createStyle: CreateStyle = async (tufts) => {
  const yarn = yarnMaterial();

  const cast = await buildCast({
    sheep: flock.map((look) => () => sheep(look, yarn.animals)),
    alpaca: pack.map((look) => () => alpaca(look, yarn.animals)),
  });

  const grass = createGrass(tufts, yarn.grass);
  const root = new Group();
  root.add(grass.mesh);

  return {
    root,
    add(id, character) {
      const puppet = createPuppet(clone(cast[id][character]!), id, Math.random);
      root.add(puppet.object);

      return puppet;
    },
    remove({ object }) {
      root.remove(object);
      freeSkeletons(object);
    },
    update: (seconds) => grass.update(seconds),
    dispose() {
      freeShapes(root);

      for (const model of [...cast.sheep, ...cast.alpaca]) freeShapes(model);
      yarn.dispose();
    },
  };
};
