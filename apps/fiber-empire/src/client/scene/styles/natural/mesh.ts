import { BufferAttribute, BufferGeometry, InstancedBufferGeometry, type Color } from "three";
import type { Triple } from "./sculpt.ts";

export type Bound = {
  bones: readonly [number, number, number, number];
  weights: readonly [number, number, number, number];
};

export type Point = {
  at: Triple;
  color: Color;
  bound: Bound;
  gloss?: number;
  /** Length of the wool here. */
  wool?: number;
  normal?: Triple;
};

export const rigid = (bone: number): Bound => ({ bones: [bone, 0, 0, 0], weights: [1, 0, 0, 0] });

export const add = (a: Triple, b: Triple, scale = 1): Triple => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
];

export const cross = (a: Triple, b: Triple): Triple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function unit(a: Triple): Triple {
  const length = Math.hypot(...a) || 1;

  return [a[0] / length, a[1] / length, a[2] / length];
}

/** Two directions across an axis; all three are at right angles. */
export function across(axis: Triple): [Triple, Triple] {
  const u = unit(cross(Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], axis));

  return [u, cross(axis, u)];
}

/** Collects everything an animal is made of into a single skinned mesh. */
export function createMesher() {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const bones: number[] = [];
  const weights: number[] = [];
  const gloss: number[] = [];
  const wool: number[] = [];
  const index: number[] = [];

  function vertex(point: Point) {
    position.push(...point.at);
    normal.push(...(point.normal ?? [0, 0, 0]));
    color.push(point.color.r, point.color.g, point.color.b);
    bones.push(...point.bound.bones);
    weights.push(...point.bound.weights);
    gloss.push(point.gloss ?? 0);
    wool.push(point.wool ?? 0);

    return position.length / 3 - 1;
  }

  /** A sheet of rows and columns; `closed` joins the last column to the first. */
  function sheet(
    rows: number,
    columns: number,
    closed: boolean,
    make: (r: number, c: number) => Point,
  ) {
    const first = position.length / 3;

    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) vertex(make(r, c));
    const start = index.length;

    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < (closed ? columns : columns - 1); c++) {
        const right = (c + 1) % columns;
        const a = first + r * columns + c;
        const b = first + r * columns + right;
        const d = first + (r + 1) * columns + c;
        const e = first + (r + 1) * columns + right;
        index.push(a, b, d, b, e, d);
      }

    // Smooth normals: the sum of the faces around each vertex
    for (let face = start; face < index.length; face += 3) {
      const corners = [index[face]!, index[face + 1]!, index[face + 2]!] as const;

      const [a, b, c] = corners.map((corner): Triple => [
        position[corner * 3]!,
        position[corner * 3 + 1]!,
        position[corner * 3 + 2]!,
      ]);

      const out = cross(add(b!, a!, -1), add(c!, a!, -1));

      for (const corner of corners)
        for (let axis = 0; axis < 3; axis++) normal[corner * 3 + axis]! += out[axis]!;
    }

    for (let corner = first; corner < position.length / 3; corner++) {
      const out = unit([normal[corner * 3]!, normal[corner * 3 + 1]!, normal[corner * 3 + 2]!]);

      for (let axis = 0; axis < 3; axis++) normal[corner * 3 + axis] = out[axis]!;
    }
  }

  function tube(
    path: readonly Triple[],
    radius: (share: number) => number,
    around: number,
    dress: (share: number, at: Triple, column: number) => Omit<Point, "at">,
    ring = false,
  ) {
    const last = path.length - 1;
    let u: Triple | null = null;

    const frames = path.map((_, index) => {
      const before = path[index ? index - 1 : ring ? last - 1 : 0]!;
      const after = path[index < last ? index + 1 : ring ? 1 : last]!;
      const along = unit(add(after, before, -1));

      if (u) {
        const lean = u[0] * along[0] + u[1] * along[1] + u[2] * along[2];
        u = unit(add(u, along, -lean));
      } else [u] = across(along);

      return { u, v: cross(along, u) };
    });

    sheet(path.length, around, true, (r, c) => {
      const angle = (c / around) * Math.PI * 2;
      const { u: right, v: up } = frames[r]!;
      const size = radius(r / last);
      const at = add(add(path[r]!, right, Math.cos(angle) * size), up, Math.sin(angle) * size);

      return { at, ...dress(r / last, at, c) };
    });
  }

  /** Part of a sphere around a pole; `size` may differ along the pole and across it. */
  function dome(
    center: Triple,
    pole: Triple,
    size: { along: number; u: number; v: number },
    until: number,
    rows: number,
    around: number,
    dress: (share: number) => Omit<Point, "at">,
  ) {
    const axis = unit(pole);
    const [u, v] = across(axis);

    sheet(rows + 1, around, true, (r, c) => {
      const lean = (Math.max(0.02, r) / rows) * until;
      const angle = (-c / around) * Math.PI * 2;
      const side = Math.sin(lean);

      return {
        at: add(
          add(add(center, axis, Math.cos(lean) * size.along), u, Math.cos(angle) * side * size.u),
          v,
          Math.sin(angle) * side * size.v,
        ),
        ...dress(r / rows),
      };
    });
  }

  function fill(geometry: BufferGeometry, scale: number, faces: number[], shade: number[]) {
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        Float32Array.from(position, (value) => value * scale),
        3,
      ),
    );
    geometry.setAttribute("normal", new BufferAttribute(Float32Array.from(normal), 3));
    geometry.setAttribute("color", new BufferAttribute(Float32Array.from(shade), 3));
    geometry.setAttribute("skinIndex", new BufferAttribute(Uint8Array.from(bones), 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(Float32Array.from(weights), 4));
    geometry.setIndex(new BufferAttribute(Uint16Array.from(faces), 1));

    return geometry;
  }

  return {
    vertex,
    index,
    sheet,
    tube,
    dome,
    /** `under` is the light that reaches the skin below the wool. */
    body(scale: number, under: number) {
      const geometry = fill(
        new BufferGeometry(),
        scale,
        index,
        color.map((value, at) => value * (wool[Math.floor(at / 3)]! > 0.03 ? under : 1)),
      );

      geometry.setAttribute("gloss", new BufferAttribute(Float32Array.from(gloss), 1));

      return geometry;
    },
    /** The woolly faces once more; the graphics card draws them as many layers. */
    fleece(scale: number, layers: number) {
      const faces: number[] = [];

      for (let face = 0; face < index.length; face += 3) {
        const corners = index.slice(face, face + 3);

        if (corners.some((corner) => wool[corner]! > 0.004)) faces.push(...corners);
      }

      const geometry = new InstancedBufferGeometry();
      geometry.instanceCount = layers;
      fill(geometry, scale, faces, color);
      geometry.setAttribute(
        "wool",
        new BufferAttribute(
          Float32Array.from(wool, (value) => value * scale),
          1,
        ),
      );

      return geometry;
    },
  };
}
