import { Color, DynamicDrawUsage, InstancedMesh, Object3D, Vector3, type Material } from "three";
import type { Tuft } from "../../herd.ts";
import { sewing } from "./sewing.ts";

const greens = ["#2f8f3a", "#46a83f", "#6abf45", "#3a9a52"];

/** Tufts of grass made of yarn ends. Eaten tufts are drawn shorter. */
export function createGrass(tufts: readonly Tuft[], material: Material) {
  const work = sewing([], 0.08);
  const blades = 15;

  for (let index = 0; index < blades; index++) {
    const angle = index * 2.39996;
    const out = Math.sqrt((index + 0.4) / blades);
    const height = 0.56 - out * 0.2 + (index % 3) * 0.05;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    work.strand({
      points: [0, 0.35, 0.7, 1].map(
        (t) =>
          new Vector3(
            x * (out * 0.1 + out * 0.24 * t ** 1.8),
            height * (t - 0.22 * out * t ** 3) - 0.02,
            z * (out * 0.1 + out * 0.24 * t ** 1.8),
          ),
      ),
      radius: (t) => 0.034 - t * 0.006,
      color: greens[index % greens.length]!,
      hold: "",
    });
  }

  const { geometry } = work.finish();
  const mesh = new InstancedMesh(geometry, material, Math.max(1, tufts.length));
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const helper = new Object3D();

  for (const index of tufts.keys())
    mesh.setColorAt(index, new Color().setHSL(0.25, 0.15, 0.88 + (index % 4) * 0.04));

  let time = 0;

  return {
    mesh,
    update(seconds: number) {
      time += seconds;

      for (const [index, tuft] of tufts.entries()) {
        const { x, z, height } = tuft;
        const eaten = seconds > 0 && tuft.guest?.activity.kind === "eat";
        const shake = eaten ? Math.sin(time * 13) * 0.09 : Math.sin(time * 1.4 + index) * 0.035;
        helper.position.set(x, 0, z);
        helper.rotation.set(shake, index * 1.7, shake * 0.6);
        // Bitten blades keep most of their width, so they look cut and not shrunk.
        const width = 0.82 + height * 0.28;
        helper.scale.set(width, height * 1.05, width);
        helper.updateMatrix();
        mesh.setMatrixAt(index, helper.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
