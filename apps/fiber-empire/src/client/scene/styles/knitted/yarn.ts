import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
} from "three";

/**
 * Yarn surfaces drawn in code. Each stitch pattern is one layer of a single texture, so an
 * animal made of crochet, knitting and yarn still costs one draw call. A layer holds the
 * normal in red and green, the depth between the strands in blue and a slight unevenness
 * of the dye in alpha.
 */
export const stitches = { crochet: 0, knit: 1, boucle: 2, ply: 3, felt: 4, bead: 5 } as const;

export type Stitch = keyof typeof stitches;

const size = 256;

type Spot = readonly [x: number, y: number, lift: number];

type Height = { depth: Float32Array; lowest: number; highest: number };

/** Lays one strand of yarn on a repeating tile; the higher strand wins at a crossing. */
function lay(depth: Float32Array, spots: Spot[], radius: number, twist: number) {
  let along = 0;

  for (const [index, [x, y, lift]] of spots.entries()) {
    const [fromX, fromY] = spots[Math.max(0, index - 1)]!;
    const [toX, toY] = spots[Math.min(spots.length - 1, index + 1)]!;
    const length = Math.hypot(toX - fromX, toY - fromY) || 1;
    const dirX = (toX - fromX) / length;
    const dirY = (toY - fromY) / length;
    along += Math.hypot(x - fromX, y - fromY);

    // Strands end round instead of cut off.
    const end = Math.min(index, spots.length - 1 - index) / (spots.length * 0.18);
    const thick = radius * Math.sqrt(Math.min(1, 0.25 + end));
    const reach = Math.ceil(thick * size);
    const centerX = Math.round(x * size);
    const centerY = Math.round(y * size);

    for (let row = -reach; row <= reach; row++)
      for (let column = -reach; column <= reach; column++) {
        const awayX = column / size;
        const awayY = row / size;
        const away = Math.hypot(awayX, awayY);

        if (away >= thick) continue;
        const across = (awayX * -dirY + awayY * dirX) / thick;
        const run = along + awayX * dirX + awayY * dirY;
        const groove = Math.abs(Math.sin(Math.PI * (run / twist + across * 0.75)));
        const height = lift + Math.sqrt(thick ** 2 - away ** 2) + groove ** 0.6 * radius * 0.2;

        const at =
          ((centerY + row + size * 2) % size) * size + ((centerX + column + size * 2) % size);

        depth[at] = Math.max(depth[at]!, height);
      }
  }
}

function curve(points: Spot[], samples = 56): Spot[] {
  // A quadratic curve through start, handle and end.
  const [start, handle, end] = points;

  return Array.from({ length: samples + 1 }, (_, index) => {
    const t = index / samples;

    const mix = (axis: 0 | 1 | 2) =>
      (1 - t) ** 2 * start![axis] + 2 * t * (1 - t) * handle![axis] + t ** 2 * end![axis];

    return [mix(0), mix(1), mix(2)];
  });
}

function measured(depth: Float32Array): Height {
  let lowest = Infinity;
  let highest = -Infinity;

  for (const height of depth) {
    lowest = Math.min(lowest, height);
    highest = Math.max(highest, height);
  }

  return { depth, lowest, highest };
}

const blank = (height = 0) => new Float32Array(size * size).fill(height);

/** Single crochet worked in rounds: squat, separate V stitches, offset in every row. */
function crochet() {
  const depth = blank(-0.03);

  for (let row = 0; row < 2; row++)
    for (let column = 0; column < 2; column++) {
      const x = (column + row * 0.5) / 2;
      const y = row / 2;
      const at = (dx: number, dy: number, lift: number): Spot => [x + dx / 2, y + dy / 2, lift];
      lay(depth, curve([at(0, 0.02, -0.03), at(0.5, -0.1, 0.0), at(1, 0.02, -0.03)]), 0.05, 0.06);
      lay(
        depth,
        curve([at(0.46, 0.08, 0.0), at(0.14, 0.32, 0.04), at(0.16, 0.92, 0.0)]),
        0.098,
        0.07,
      );
      lay(
        depth,
        curve([at(0.54, 0.08, 0.0), at(0.86, 0.32, 0.04), at(0.84, 0.92, 0.0)]),
        0.098,
        0.07,
      );
    }

  return measured(depth);
}

/** Stockinette: columns of long Vs that sit in each other. */
function knit() {
  const depth = blank(-0.03);

  for (let row = 0; row < 2; row++)
    for (let column = 0; column < 2; column++) {
      const at = (dx: number, dy: number, lift: number): Spot => [
        (column + dx) / 2,
        (row + dy) / 2,
        lift,
      ];

      lay(
        depth,
        curve([at(0.46, -0.28, -0.04), at(0.32, 0.3, 0.05), at(0.18, 0.98, 0)]),
        0.105,
        0.08,
      );
      lay(
        depth,
        curve([at(0.54, -0.28, -0.04), at(0.68, 0.3, 0.05), at(0.82, 0.98, 0)]),
        0.105,
        0.08,
      );
    }

  return measured(depth);
}

/** The curly ground below the real loops of a fleece. */
function boucle(random: () => number) {
  const depth = blank(-0.04);

  for (let loop = 0; loop < 120; loop++) {
    const x = random();
    const y = random();
    const radius = 0.045 + random() * 0.03;
    const start = random() * Math.PI * 2;
    const lift = random() * 0.05;
    lay(
      depth,
      Array.from({ length: 60 }, (_, index): Spot => {
        const angle = start + (index / 59) * Math.PI * 1.7;

        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, lift];
      }),
      0.034,
      0.05,
    );
  }

  return measured(depth);
}

/** Plied yarn: u runs along the strand, v around it. */
function ply() {
  const depth = blank();

  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const turn = (column / size) * 2 + (row / size) * 3;
      const fibre = Math.sin((column * 3 - row * 5) * ((Math.PI * 2 * 4) / size)) * 0.004;
      depth[row * size + column] = Math.abs(Math.sin(turn * Math.PI)) ** 0.55 * 0.12 + fibre;
    }

  return measured(depth);
}

function felt(random: () => number) {
  const depth = blank(-0.004);

  for (let hair = 0; hair < 420; hair++) {
    const x = random();
    const y = random();
    const angle = random() * Math.PI * 2;

    const at = (away: number, side: number): Spot => [
      x + Math.cos(angle) * away - Math.sin(angle) * side,
      y + Math.sin(angle) * away + Math.cos(angle) * side,
      0,
    ];

    lay(depth, curve([at(0, 0), at(0.07, 0.03), at(0.14, 0)], 24), 0.009, 1);
  }

  return measured(depth);
}

export function seeded(seed: number) {
  let state = seed;

  return () => {
    state = (state * 16807) % 2147483647;

    return state / 2147483647;
  };
}

function yarnTexture() {
  const random = seeded(4711);
  const layers = [crochet(), knit(), boucle(random), ply(), felt(random), measured(blank())];
  const data = new Uint8Array(size * size * 4 * layers.length);

  for (const [layer, { depth, lowest, highest }] of layers.entries()) {
    const span = highest - lowest || 1;
    const read = (x: number, y: number) => depth[((y + size) % size) * size + ((x + size) % size)]!;

    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const slopeX = ((read(x + 1, y) - read(x - 1, y)) * size) / 2;
        const slopeY = ((read(x, y + 1) - read(x, y - 1)) * size) / 2;
        const length = Math.hypot(slopeX, slopeY, 1);
        const at = ((layer * size + y) * size + x) * 4;
        data[at] = 127.5 - (slopeX / length) * 127.5;
        data[at + 1] = 127.5 - (slopeY / length) * 127.5;
        data[at + 2] = highest === lowest ? 255 : ((read(x, y) - lowest) / span) * 255;
        data[at + 3] = 118 + random() * 20;
      }
  }

  const texture = new DataArrayTexture(data, size, size, layers.length);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  // Far away the stitches fade into their average instead of flickering.
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
}

/** A material for geometry with two attributes: `yarn` is the texture
 * position and layer, `fluff` the direction of the surface below a loop and its shade. */
export function yarnMaterial() {
  const texture = yarnTexture();

  const create = () => {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

    material.onBeforeCompile = (shader) => {
      shader.uniforms.yarnMap = { value: texture };
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec3 yarn;\nattribute vec4 fluff;\nvarying vec3 vYarn;",
        )
        .replace(
          "#include <beginnormal_vertex>",
          `#include <beginnormal_vertex>
          // Single loops are smaller than a pixel far away and would flicker. There they
          // take the light of the fleece as a whole.
          float calm = smoothstep(17.0, 34.0, distance(cameraPosition, modelMatrix[3].xyz));
          objectNormal = mix(objectNormal, fluff.xyz, calm);
          vColor.rgb *= mix(1.0, 0.93 / fluff.w, calm * step(fluff.w, 1.5));`,
        )
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvYarn = yarn;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform highp sampler2DArray yarnMap;
          varying vec3 vYarn;`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float yarnLayer = floor(vYarn.z + 0.5);
          vec4 yarnTexel = texture(yarnMap, vec3(vYarn.xy, yarnLayer));
          bool isBead = yarnLayer > 4.5;
          if (!isBead) {
            float depth = smoothstep(0.0, 0.85, yarnTexel.b);
            // Shaded wool keeps its colour, so the gaps get richer instead of grey.
            diffuseColor.rgb = mix(pow(diffuseColor.rgb, vec3(1.4)) * 0.5, diffuseColor.rgb, depth);
            diffuseColor.rgb *= 0.5 + yarnTexel.a;
          }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nif (isBead) roughnessFactor = 0.16;",
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          vec3 yarnDx = dFdx(-vViewPosition);
          vec3 yarnDy = dFdy(-vViewPosition);
          vec2 yarnU = dFdx(vYarn.xy);
          vec2 yarnV = dFdy(vYarn.xy);
          vec3 yarnA = cross(yarnDy, normal);
          vec3 yarnB = cross(normal, yarnDx);
          vec3 yarnT = yarnA * yarnU.x + yarnB * yarnV.x;
          vec3 yarnS = yarnA * yarnU.y + yarnB * yarnV.y;
          float yarnScale = max(dot(yarnT, yarnT), dot(yarnS, yarnS));
          if (yarnScale > 0.0) {
            vec2 yarnTilt = (yarnTexel.rg * 2.0 - 1.0) * inversesqrt(yarnScale);
            float yarnUp = sqrt(max(0.05, 1.0 - dot(yarnTexel.rg * 2.0 - 1.0, yarnTexel.rg * 2.0 - 1.0)));
            normal = normalize(yarnT * yarnTilt.x + yarnS * yarnTilt.y + normal * yarnUp);
          }`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          if (!isBead) {
            // Loose fibres catch the light along the outline.
            float yarnRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
            reflectedLight.indirectDiffuse += diffuseColor.rgb * yarnRim * 0.35;
          }`,
        );
    };

    return material;
  };

  // Skinned, instanced and plain meshes need different programs, so they get their own material.
  const animals = create();
  const grass = create();
  const pieces = create();

  return {
    animals,
    grass,
    pieces,
    dispose() {
      animals.dispose();
      grass.dispose();
      pieces.dispose();
      texture.dispose();
    },
  };
}
