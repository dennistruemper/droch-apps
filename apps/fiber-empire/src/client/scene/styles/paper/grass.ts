import { InstancedMesh, Matrix4, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { stubble, type Tuft } from "../../herd.ts";
import { fixedIds, meadowRadius, pasture, slots } from "../../layout.ts";
import { faceted, seeded, sweep } from "../../shapes.ts";

const fullHeight = 0.5;

/** Blades one unit high that lean outwards, dark at the ground and light at the tips. */
function tuft(blades: number, spread: number, seed: number): BufferGeometry {
  const random = seeded(seed);

  return mergeGeometries(
    Array.from({ length: blades }, (_, index) => {
      const share = (index + 0.5) / blades;
      const angle = index * 2.39996;
      const root = Math.sqrt(share) * spread * 0.55;
      const lean = (0.25 + share * 0.9) * spread;
      const height = (1 - share * 0.35) * (0.85 + random() * 0.15);

      const at = (out: number, y: number) =>
        [Math.cos(angle) * out + 0.001 * y, y, Math.sin(angle) * out] as const;

      return sweep(
        "grass",
        [
          { at: at(root, -0.03), radius: [0.03, 0.022], paint: "grassDark" },
          { at: at(root + lean * 0.25, height * 0.5), radius: [0.034, 0.018], paint: "grass" },
          {
            at: at(root + lean * 0.62, height * 0.82),
            radius: [0.022, 0.012],
            paint: "grassLight",
          },
          { at: at(root + lean, height), radius: 0.002, paint: "grassLight" },
        ],
        3,
      );
    }),
  );
}

/** The tufts the animals eat. */
export function createPastureGrass(tufts: readonly Tuft[]) {
  const mesh = new InstancedMesh(tuft(17, 0.24, 1), faceted, tufts.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  let time = 0;

  return {
    mesh,
    update(seconds: number) {
      time += seconds;

      for (const [index, item] of tufts.entries()) {
        const grown = (item.height - stubble) / (1 - stubble);
        const width = 0.8 + 0.35 * grown;
        const shaking = item.guest?.activity.kind === "eat" && seconds > 0;
        const lean = shaking ? Math.sin(time * 13 + index) * 0.09 : Math.sin(time + index) * 0.03;
        matrix.makeRotationY(index * 1.9);
        const { elements } = matrix;
        elements[0]! *= width;
        elements[2]! *= width;
        elements[8]! *= width;
        elements[10]! *= width;
        // Leaning shifts the tips and leaves the roots where they are.
        elements[4] = lean * fullHeight * item.height;
        elements[5] = fullHeight * item.height;
        mesh.setMatrixAt(index, matrix.setPosition(item.x, 0, item.z));
      }

      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Low grass outside the pasture, clear of everything that is built there. */
export function meadowGrass() {
  const random = seeded(9);
  const taken = fixedIds.flatMap((id) => slots(id));
  const places: { x: number; z: number }[] = [];

  for (let index = 0; index < 170; index++) {
    const angle = index * 2.39996 + random();
    const inner = pasture.outer + 1.2;
    const radius = Math.sqrt(inner ** 2 + random() * ((meadowRadius - 1) ** 2 - inner ** 2));
    const place = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };

    if (taken.every(({ x, z }) => Math.hypot(x - place.x, z - place.z) > 2.7)) places.push(place);
  }

  const mesh = new InstancedMesh(tuft(7, 0.22, 2), faceted, places.length);
  mesh.receiveShadow = true;

  for (const [index, { x, z }] of places.entries()) {
    const size = 0.8 + random() * 0.5;
    mesh.setMatrixAt(
      index,
      new Matrix4()
        .makeRotationY(random() * 6)
        .scale(new Vector3(size, size * 0.27, size))
        .setPosition(x, 0, z),
    );
  }

  return mesh;
}
