import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import type { Tuft } from "../../herd.ts";

const blades = 34;

/** One tuft of curved blades, a little under one unit wide and high. */
function tuftGeometry() {
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const root = new Color("#3f7a35");
  const tip = new Color("#a6cf5e");
  const shade = new Color();

  for (let blade = 0; blade < blades; blade++) {
    // The golden angle again: a round tuft without visible rows
    const angle = blade * 2.39996;
    const away = Math.sqrt((blade + 0.5) / blades);
    const lean = 0.12 + away * 0.42 + ((blade * 7) % 5) * 0.03;
    const height = 1 - away * 0.35 - ((blade * 3) % 7) * 0.045;
    const turn = angle + 0.6 + ((blade * 5) % 4) * 0.3;
    const first = position.length / 3;

    for (const [step, width] of [0.045, 0.04, 0.026, 0].entries()) {
      const share = step / 3;
      const out = away * 0.3 + lean * share * share;
      const x = Math.cos(angle) * out;
      const z = Math.sin(angle) * out;
      shade.copy(root).lerp(tip, share * (0.75 + ((blade * 11) % 6) * 0.05));

      for (const side of width ? [1, -1] : [0]) {
        position.push(
          x + Math.cos(turn) * width * side,
          height * share * (1 - lean * share * 0.25),
          z + Math.sin(turn) * width * side,
        );
        color.push(shade.r, shade.g, shade.b);
      }
    }

    for (const at of [0, 2]) index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    index.push(4, 5, 6);

    for (let corner = index.length - 15; corner < index.length; corner++) index[corner]! += first;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(position), 3));
  // Blades take the light of the meadow around them.
  geometry.setAttribute(
    "normal",
    new BufferAttribute(
      Float32Array.from(position, (_, at) => (at % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setAttribute("color", new BufferAttribute(Float32Array.from(color), 3));
  geometry.setIndex(index);

  return geometry;
}

/** The tufts of the pasture in a single draw call. Eaten blades are cut off, not shrunk. */
export function createGrass(tufts: readonly Tuft[]) {
  const geometry = tuftGeometry();
  const heights = new InstancedBufferAttribute(new Float32Array(tufts.length), 1);
  geometry.setAttribute("grown", heights);
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide });
  const wind = { value: 0 };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float grown;
        uniform float wind;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = position;
        float cut = max( 0.0, position.y - grown );
        transformed.y -= cut;
        transformed.xz *= 1.0 - 0.45 * cut;
        float gust = wind + instanceMatrix[ 3 ].x * 0.6 + instanceMatrix[ 3 ].z * 0.4;
        transformed.x += sin( gust ) * 0.09 * transformed.y * transformed.y;
        transformed.z += sin( gust * 0.7 + 1.0 ) * 0.06 * transformed.y * transformed.y;`,
      );
    // Both sides of a blade are lit from above.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
      normal = normalize( vNormal );`,
    );
  };

  const mesh = new InstancedMesh(geometry, material, tufts.length);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);

  for (const [index, { x, z }] of tufts.entries()) {
    const size = 0.38 + ((index * 5) % 7) * 0.018;
    matrix.compose(
      new Vector3(x, 0, z),
      turn.setFromAxisAngle(up, index * 1.3),
      new Vector3(size, size * 0.98, size),
    );
    mesh.setMatrixAt(index, matrix);
  }

  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  return {
    mesh,
    update(seconds: number) {
      wind.value += seconds * 1.3;

      for (const [index, { height }] of tufts.entries()) heights.setX(index, height);
      heights.needsUpdate = true;
    },
  };
}
