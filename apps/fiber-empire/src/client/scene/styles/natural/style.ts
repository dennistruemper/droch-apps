import { Group, Mesh } from "three";
import type { CreateStyle } from "../style.ts";
import { createRabbitPuppet } from "../rabbit.ts";
import { buildCast, freeShapes, freeSkeletons } from "../workshop.ts";
import { wearLayers } from "./fleece.ts";
import { createGrass } from "./grass.ts";
import { createPuppet } from "./puppet.ts";
import { copyAnimal, createWorkshop, detailAt, flock, herd, trip } from "./workshop.ts";

/** Smooth bodies with curly wool. */
export const createStyle: CreateStyle = async (tufts) => {
  const workshop = createWorkshop();

  const cast = await buildCast({
    sheep: flock.map((breed) => () => workshop.make(breed)),
    alpaca: herd.map((breed) => () => workshop.make(breed)),
    angora: workshop.rabbits,
    goat: trip.map((breed) => () => workshop.make(breed)),
  });

  const grass = createGrass(tufts);
  const root = new Group();
  const puppets = new Set<ReturnType<typeof createPuppet>>();
  root.add(grass.mesh);

  return {
    root,
    add(id, character) {
      if (id === "angora") {
        const model = cast[id][character]!.clone();
        let coat = 1;
        model.traverse((child) => {
          if (child instanceof Mesh && child.name === "fluff") wearLayers(child, () => coat);
        });
        root.add(model);

        return createRabbitPuppet(model, Math.random, (share) => {
          coat = share;
        });
      }

      const puppet = createPuppet(copyAnimal(cast[id][character]!), id, Math.random);
      puppets.add(puppet);
      root.add(puppet.object);

      return puppet;
    },
    remove({ object }) {
      for (const puppet of puppets) if (puppet.object === object) puppets.delete(puppet);
      root.remove(object);
      freeSkeletons(object);
    },
    update(seconds, camera) {
      grass.update(seconds);

      for (const puppet of puppets)
        puppet.setDetail(detailAt(puppet.object.position.distanceTo(camera)));
    },
    dispose() {
      freeShapes(root);
      grass.mesh.material.dispose();

      for (const model of Object.values(cast).flat()) freeShapes(model);
      workshop.dispose();
    },
  };
};
