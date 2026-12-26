import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Coloured building blocks for the models. */

export type Triple = readonly [number, number, number];

type Placement = { at?: Triple; turn?: Triple; size?: Triple | number };

const colors = {
  wool: "#fff6e6",
  curls: "#f3dcb4",
  skin: "#f2c3a4",
  dark: "#4a3728",
  alpaca: "#d9a877",
  alpacaLight: "#f0d3ae",
  wood: "#a9713f",
  woodDark: "#7a4e2c",
  cream: "#fff3e0",
  rose: "#e8a0bf",
  lavender: "#a99ad6",
  sage: "#93c088",
  orange: "#e07b39",
  orangeDark: "#c4602a",
  blue: "#8fc1dd",
  yellow: "#f3cf72",
  brick: "#c9775a",
  brickDark: "#a65b45",
  barn: "#d0605e",
  leaf: "#7fb069",
  leafDark: "#669a56",
  stone: "#cfc4b8",
  oat: "#e6cfa6",
  cocoa: "#8d6248",
  cocoaDark: "#6b4733",
  ash: "#a9a3a3",
  ashLight: "#d2cdca",
  snow: "#fffdf8",
  coal: "#3d3431",
  coalLight: "#5a4d48",
  hoof: "#4b3a30",
  horn: "#d3b88f",
  hornDark: "#a98a62",
  blush: "#e9a898",
  ink: "#211a18",
  grassDark: "#5c9a48",
  grass: "#7dba58",
  grassLight: "#a5d271",
} as const;

export type Paint = keyof typeof colors;

/** One coloured shape, placed inside its model. */
export function part(geometry: BufferGeometry, paint: Paint, placement: Placement = {}) {
  const { at = [0, 0, 0], turn = [0, 0, 0], size = 1 } = placement;
  const scale = typeof size === "number" ? new Vector3(size, size, size) : new Vector3(...size);
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;

  shape.applyMatrix4(
    new Matrix4().compose(
      new Vector3(...at),
      new Quaternion().setFromEuler(new Euler(...turn)),
      scale,
    ),
  );
  shape.deleteAttribute("uv");

  const { r, g, b } = new Color(colors[paint]);
  const { count } = shape.getAttribute("position");
  const values = new Float32Array(count * 3);

  for (let index = 0; index < count; index++) values.set([r, g, b], index * 3);
  shape.setAttribute("color", new Float32BufferAttribute(values, 3));

  return shape;
}

export const box = (paint: Paint, size: Triple, at: Triple, turn: Triple = [0, 0, 0]) =>
  part(new BoxGeometry(...size), paint, { at, turn });

export const ball = (paint: Paint, size: Triple | number, at: Triple, detail = 1) =>
  part(new IcosahedronGeometry(1, detail), paint, { at, size });

export const rod = (
  paint: Paint,
  radius: number,
  length: number,
  at: Triple,
  turn: Triple = [0, 0, 0],
  top = radius,
) => part(new CylinderGeometry(top, radius, length, 10), paint, { at, turn });

export const faceted = new MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
});

export const smooth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

/** Merges a model into one mesh, so each copy costs a single draw call. */
export function solid(parts: BufferGeometry[], material = faceted) {
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

/** Repeatable randomness, so a model looks the same after every reload. */
export function seeded(seed: number) {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

type Ring = {
  at: Triple;
  /** Half the width and half the height of the cross-section. */
  radius: readonly [number, number] | number;
  paint?: Paint;
};

/**
 * A faceted body along a line of cross-sections, for everything that tapers or bends.
 * The line must not run along x, which stays the width of every section.
 */
export function sweep(paint: Paint, rings: Ring[], sides = 8) {
  const centers = rings.map(({ at }) => new Vector3(...at));

  const outline = rings.map(({ radius }, index) => {
    const center = centers[index]!;
    const along = (centers[index + 1] ?? center).clone().sub(centers[index - 1] ?? center);
    along.normalize();
    const across = new Vector3(1, 0, 0).addScaledVector(along, -along.x).normalize();
    const up = along.clone().cross(across);
    const [width, height] = typeof radius === "number" ? [radius, radius] : radius;

    return Array.from({ length: sides }, (_, side) => {
      const angle = ((side + 0.5) / sides) * Math.PI * 2;

      return center
        .clone()
        .addScaledVector(across, Math.cos(angle) * width)
        .addScaledVector(up, Math.sin(angle) * height);
    });
  });

  const points: Vector3[] = [];
  const tones: Color[] = [];
  const last = rings.length - 1;

  function face(ring: number, ...corners: Vector3[]) {
    points.push(...corners);
    const color = new Color(colors[rings[ring]!.paint ?? paint]);
    tones.push(color, color, color);
  }

  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    face(0, centers[0]!, outline[0]![next]!, outline[0]![side]!);
    face(last, centers[last]!, outline[last]![side]!, outline[last]![next]!);

    for (let ring = 0; ring < last; ring++) {
      const [a, b] = [outline[ring]![side]!, outline[ring]![next]!];
      const [d, c] = [outline[ring + 1]![side]!, outline[ring + 1]![next]!];
      face(ring, a, b, c);
      face(ring, a, c, d);
    }
  }

  const shape = new BufferGeometry().setFromPoints(points);
  shape.setAttribute(
    "color",
    new Float32BufferAttribute(
      tones.flatMap(({ r, g, b }) => [r, g, b]),
      3,
    ),
  );
  shape.computeVertexNormals();

  return shape;
}

/** Moves finished parts together, turning them around their shared origin first. */
export function moved(parts: BufferGeometry[], at: Triple, turn: Triple = [0, 0, 0]) {
  const matrix = new Matrix4().makeRotationFromEuler(new Euler(...turn, "YXZ")).setPosition(...at);

  for (const shape of parts) shape.applyMatrix4(matrix);

  return parts;
}

type Fleece = {
  /** The body below the wool. */
  at: Triple;
  size: Triple;
  clumps: number;
  /** Size of one clump. */
  clump: number;
  /** Long hair hangs down instead of curling up. */
  locks?: number;
  /** Leaves places bare, by direction from the middle. */
  bare?: ((direction: Vector3) => boolean) | undefined;
  seed?: number;
};

/**
 * Wool as overlapping faceted clumps around a core. Their inner sides are darker, which
 * keeps the clumps readable from far away. Faces hidden inside other clumps are left out.
 */
export function fleece(paint: Paint, options: Fleece): BufferGeometry[] {
  const { clumps, clump, locks = 1, bare, seed = 1 } = options;
  const random = seeded(seed);
  const at = new Vector3(...options.at);
  const size = new Vector3(...options.size);
  const base = new Color(colors[paint]);
  const core = new Matrix4().makeScale(size.x, size.y, size.z).setPosition(at);
  const shapes = [core];

  for (let index = 0; index < clumps; index++) {
    // The golden angle spreads the clumps evenly; a little disorder hides the pattern.
    const height = 1 - (2 * (index + 0.5)) / clumps;
    const angle = index * 2.39996 + random() * 0.5;
    const ring = Math.sqrt(1 - height ** 2);
    const direction = new Vector3(Math.cos(angle) * ring, height, Math.sin(angle) * ring);
    const radius = clump * (0.85 + random() * 0.35);

    if (bare?.(direction)) continue;
    const out = direction.clone().divide(size).normalize();
    const down = new Vector3(0, -1, 0).addScaledVector(out, out.y);

    if (down.lengthSq() < 0.01) down.set(0, 0, -1);
    down.normalize();
    const turn = new Matrix4().makeBasis(down.clone().cross(out), down, out);
    turn.scale(new Vector3(radius, radius * locks, radius * 0.85));
    const middle = direction.multiply(size).add(at);
    middle.addScaledVector(down, radius * (locks - 1) * 0.6);
    shapes.push(turn.setPosition(middle));
  }

  const inside = shapes.map((shape) => shape.clone().invert());
  const probe = new Vector3();

  /** Which side of its clump a point is on; the inner half only faces the core. */
  const outwards = (self: number, point: Vector3) =>
    probe.copy(point).applyMatrix4(inside[self]!).z;

  const reach = Math.max(size.x, size.y, size.z);

  return shapes.map((matrix, self) => {
    // Small clumps do with plain icosahedra, slightly larger to fill the same space.
    const fine = clump >= 0.1 || self === 0;
    const shape = new IcosahedronGeometry(fine ? 1 : 1.12, fine ? 1 : 0);
    shape.deleteAttribute("uv");
    const position = shape.getAttribute("position");
    const stretch = 7 + random() * 9;
    const tone = 0.96 + random() * 0.06;
    const points: number[] = [];
    const paints: number[] = [];

    for (let face = 0; face < position.count; face += 3) {
      const corners = [0, 1, 2].map((corner) => {
        const point = new Vector3().fromBufferAttribute(position, face + corner);
        // Depends only on the place, so neighbouring faces stay together.
        const bump = Math.sin(point.x * stretch) * Math.sin(point.y * stretch + point.z * 5);

        return point.multiplyScalar(self ? 1 + bump * 0.1 : 1).applyMatrix4(matrix);
      });

      const hidden =
        (self > 0 && corners.every((corner) => outwards(self, corner) < 0)) ||
        inside.some(
          (other, index) =>
            index !== self &&
            corners.every((corner) => probe.copy(corner).applyMatrix4(other).lengthSq() < 0.76),
        );

      if (hidden) continue;

      for (const corner of corners) {
        points.push(corner.x, corner.y, corner.z);
        const depth = probe.copy(corner).sub(at).divide(size).length() - 0.92;
        const crevice = Math.min(1, Math.max(0, depth / ((clump * 0.9) / reach + 0.12)));
        const under = probe.y < 0 ? probe.y * 0.1 : 0;
        const light = tone * (0.74 + 0.26 * crevice) + under;
        paints.push(base.r * light, base.g * light * 0.99, base.b * light * 0.97);
      }
    }

    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(points, 3));
    result.setAttribute("color", new Float32BufferAttribute(paints, 3));
    result.computeVertexNormals();

    return result;
  });
}
