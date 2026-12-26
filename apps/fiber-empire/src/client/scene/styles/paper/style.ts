import { Group } from "three";
import { faceted } from "../../shapes.ts";
import { createRabbitPuppet } from "../rabbit.ts";
import { createCrowd } from "../crowd.ts";
import type { CreateStyle } from "../style.ts";
import { buildCast, freeShapes } from "../workshop.ts";
import { alpacas, goats, sheep } from "./animals.ts";
import { createPastureGrass, meadowGrass } from "./grass.ts";
import { rabbits } from "./rabbits.ts";
import { createPuppet } from "./rig.ts";

/** Faceted animals, as if folded from paper. */
export const createStyle: CreateStyle = async (tufts) => {
  const cast = await buildCast({ sheep, alpaca: alpacas, angora: rabbits, goat: goats });
  const crowd = createCrowd(faceted);
  const grass = createPastureGrass(tufts);
  const root = new Group();
  root.add(crowd.batch, grass.mesh, meadowGrass());

  return {
    root,
    add(id, character) {
      const model = cast[id][character]!.clone();

      const puppet =
        id === "angora"
          ? createRabbitPuppet(model, Math.random)
          : createPuppet(model, id, Math.random);

      crowd.add(puppet.object);

      return puppet;
    },
    remove: ({ object }) => crowd.remove(object),
    update(seconds) {
      crowd.update();
      grass.update(seconds);
    },
    dispose() {
      crowd.dispose();
      freeShapes(root);

      for (const model of Object.values(cast).flat()) freeShapes(model);
    },
  };
};
