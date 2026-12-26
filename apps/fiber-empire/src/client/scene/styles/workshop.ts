import { InstancedMesh, Mesh, SkinnedMesh, type Object3D } from "three";
import type { AnimalId } from "../layout.ts";

/** Builds one model per character and lets the page answer to clicks in between. */
export async function buildCast<Model>(
  recipes: Record<AnimalId, readonly (() => Model)[]>,
): Promise<Record<AnimalId, Model[]>> {
  const cast: Record<AnimalId, Model[]> = { sheep: [], alpaca: [], angora: [] };

  for (const id of ["sheep", "alpaca", "angora"] as const)
    for (const recipe of recipes[id]) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      cast[id].push(recipe());
    }

  return cast;
}

/** Frees what the graphics card holds for a model and everything inside it. */
export function freeShapes(object: Object3D) {
  object.traverse((child) => {
    if (child instanceof SkinnedMesh) child.skeleton.dispose();

    if (child instanceof Mesh) child.geometry.dispose();

    if (child instanceof InstancedMesh) child.dispose();
  });
}

/** Every copy of a skinned animal keeps the state of its bones in a small texture. */
export function freeSkeletons(object: Object3D) {
  object.traverse((child) => {
    if (child instanceof SkinnedMesh) child.skeleton.dispose();
  });
}
