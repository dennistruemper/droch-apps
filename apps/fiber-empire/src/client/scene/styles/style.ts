import type { Object3D, Vector3 } from "three";
import type { AnimalStyleId } from "../../../domain/index.ts";
import type { Animal, Build, Tuft } from "../herd.ts";
import type { AnimalId } from "../layout.ts";

/** The body of one animal. The scene moves and turns its `object`; the rest is its own. */
export type Puppet = {
  readonly object: Object3D;
  readonly build: Build;
  /** Shows how much wool it wears: 0 is freshly shorn, 1 a full coat. */
  groom(coat: number): void;
  /** Takes a natural pose at once, without movement. */
  hold(animal: Animal): void;
  /** Follows the animal, which has already moved. */
  update(animal: Animal, seconds: number): void;
};

/** One look for all animals and the grass they eat. */
export type AnimalStyle = {
  /** Everything the style draws, for the scene to show. */
  readonly root: Object3D;
  add(id: AnimalId, character: number): Puppet;
  remove(puppet: Puppet): void;
  /** Runs every frame after the puppets; `seconds` is 0 when nothing should move. */
  update(seconds: number, camera: Vector3): void;
  dispose(): void;
};

export type CreateStyle = (tufts: readonly Tuft[]) => Promise<AnimalStyle>;

/** Each style is its own download, so players only fetch the ones they look at. */
const styles: Record<AnimalStyleId, () => Promise<{ createStyle: CreateStyle }>> = {
  paper: () => import("./paper/style.ts"),
  natural: () => import("./natural/style.ts"),
  knitted: () => import("./knitted/style.ts"),
  storybook: () => import("./storybook/style.ts"),
};

export async function loadStyle(id: AnimalStyleId, tufts: readonly Tuft[]) {
  const { createStyle } = await styles[id]();

  return createStyle(tufts);
}
