import { Color, ConeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import type { Tuft } from "../../herd.ts";

const blades = 9;
const greens = ["#529850", "#83b933", "#378061"].map((value) => new Color(value));

/** Broad drawn-looking blades; eaten tufts are shorter. */
export function createGrass(tufts: readonly Tuft[]) {
  const mesh = new InstancedMesh(
    new ConeGeometry(0.065, 1, 4).translate(0, 0.5, 0),
    new MeshStandardMaterial(),
    tufts.length * blades,
  );

  mesh.frustumCulled = false;

  for (let index = 0; index < mesh.count; index++)
    mesh.setColorAt(index, greens[index % greens.length]!);

  const matrix = new Matrix4();
  const turn = new Matrix4();
  const size = new Vector3();

  return {
    mesh,
    update() {
      for (const [index, { x, z, height }] of tufts.entries())
        for (let blade = 0; blade < blades; blade++) {
          const angle = blade * 2.4;
          const out = blade * 0.021;
          matrix
            .makeRotationZ(0.18 + blade * 0.069)
            .premultiply(turn.makeRotationY(angle))
            .scale(size.set(1, height * (0.47 - out), 1))
            .setPosition(x - out * Math.cos(angle), 0, z + out * Math.sin(angle));
          mesh.setMatrixAt(index * blades + blade, matrix);
        }

      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
