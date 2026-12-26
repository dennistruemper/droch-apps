import {
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Quaternion,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { seeded, stitches, type Stitch } from "./yarn.ts";

export type Triple = readonly [number, number, number];

/** Which bones move a point, and how much each. */
export type Weights = readonly (readonly [bone: string, share: number])[];

type Hold = string | ((x: number, y: number, z: number) => Weights);

export type Place = { at?: Triple; turn?: Triple };

export type Piece = {
  color: string | ((row: number) => string);
  hold: Hold;
  stitch?: Stitch;
};

type Shape = Piece &
  Place & {
    /** Radius and position along the axis (+z before turning), from one end to the other. */
    profile: (t: number) => readonly [radius: number, along: number];
    /** Flattens the cross-section. */
    width?: number;
    height?: number;
    /** Part of the way around, for a blanket over a back. */
    arc?: readonly [from: number, to: number];
    sides?: number;
  };

export type Strand = Piece & {
  points: Vector3[];
  radius: number | ((t: number) => number);
  sides?: number;
  closed?: boolean;
  /** Fleece loops exist twice: fine for close views and coarse for the rest. */
  /** Its value is the direction of the fleece's surface. */
  loop?: Vector3;
  /** Length of yarn covered by one copy of the pattern, relative to the thickness. */
  pattern?: number;
};

/** Ranges of the triangle list: near draws loops + body, far draws body + far loops. */
export type Detail = { body: number; near: number; far: number };

/** Collects yarn parts and joins them into one geometry. `gauge` is the stitch size. */
export function sewing(bones: readonly string[], gauge: number) {
  const position: number[] = [];
  const normals: number[] = [];
  const yarn: number[] = [];
  const fluff: number[] = [];
  const colors: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const body: number[] = [];
  const near: number[] = [];
  const far: number[] = [];
  const tint = new Color();

  function vertex(
    at: Vector3,
    normal: Vector3,
    u: number,
    v: number,
    stitch: Stitch,
    color: string,
    hold: Hold,
    shade = 1,
    surface: Vector3 | null = null,
  ) {
    position.push(at.x, at.y, at.z);
    normals.push(normal.x, normal.y, normal.z);
    yarn.push(u, v, stitches[stitch]);
    // A shade of 2 marks everything that is not a loop.
    fluff.push(...(surface ?? normal).toArray(), surface ? shade : 2);
    tint.set(color);
    colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    const weights = typeof hold === "string" ? ([[hold, 1]] as const) : hold(at.x, at.y, at.z);

    for (let slot = 0; slot < 4; slot++) {
      const [bone, share] = weights[slot] ?? ["", 0];
      skinIndex.push(Math.max(0, bones.indexOf(bone)));
      skinWeight.push(share);
    }

    return position.length / 3 - 1;
  }

  const corner = (index: number, from: number[], target: Vector3) =>
    target.fromArray(from, index * 3);

  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();

  /** Adds a triangle, wound so that it faces the way its normals point. */
  function triangle(into: number[], one: number, two: number, three: number) {
    corner(one, position, a);
    corner(two, position, b).sub(a);
    corner(three, position, c).sub(a);
    b.cross(c);

    if (b.lengthSq() < 1e-14) return;
    corner(one, normals, n);
    n.add(corner(two, normals, a)).add(corner(three, normals, a));

    if (b.dot(n) < 0) into.push(one, three, two);
    else into.push(one, two, three);
  }

  function quad(into: number[], one: number, two: number, three: number, four: number) {
    triangle(into, one, two, four);
    triangle(into, two, three, four);
  }

  /**
   * A stuffed shape worked in rounds. Every row gets a whole number of stitches, fewer
   * towards the ends, just like real crochet; so stitches keep their size at the poles.
   */
  function round({
    profile,
    color,
    hold,
    stitch = "crochet",
    width = 1,
    height = 1,
    arc,
    sides,
    at = [0, 0, 0],
    turn = [0, 0, 0],
  }: Shape) {
    const place = new Matrix4().compose(
      new Vector3(...at),
      new Quaternion().setFromEuler(new Euler(...turn)),
      new Vector3(1, 1, 1),
    );

    const turned = new Matrix3().setFromMatrix4(place);
    // One tile holds many bouclé curls but only two stitches.
    const scale = stitch === "boucle" ? 3 : 1;
    const samples = 80;
    const lengths = [0];
    let widest = 0;

    for (let index = 1; index <= samples; index++) {
      const [r0, a0] = profile((index - 1) / samples);
      const [r1, a1] = profile(index / samples);
      lengths.push(lengths[index - 1]! + Math.hypot((r1 - r0) * Math.max(width, height), a1 - a0));
      widest = Math.max(widest, r1 * Math.max(width, height));
    }

    const total = lengths[samples]!;
    const rows = Math.max(4, Math.round(total / (gauge * 0.92)));
    // Few large stitches still need enough points to look round.
    const perBand = rows > 15 ? 2 : rows < 9 ? 0.5 : 1;
    const around = sides ?? Math.max(10, Math.min(22, Math.round(11 + widest * 20)));
    const [from, to] = arc ?? [0, Math.PI * 2];

    const spot = (row: number) => {
      const wanted = (row / rows) * total;

      const index = Math.max(
        1,
        lengths.findIndex((length) => length >= wanted - 1e-9),
      );

      const span = lengths[index]! - lengths[index - 1]! || 1;

      return Math.min(1, (index - 1 + (wanted - lengths[index - 1]!) / span) / samples);
    };

    const ring = (row: number, count: number, paint: string) => {
      const t = spot(row);
      const [radius, along] = profile(t);
      const [r0, a0] = profile(Math.max(0, t - 0.004));
      const [r1, a1] = profile(Math.min(1, t + 0.004));

      return Array.from({ length: around + 1 }, (_, index) => {
        const angle = from + ((to - from) * index) / around;

        const point = new Vector3(
          Math.cos(angle) * radius * width,
          Math.sin(angle) * radius * height,
          along,
        ).applyMatrix4(place);

        const normal = new Vector3(
          (Math.cos(angle) * (a1 - a0)) / width,
          (Math.sin(angle) * (a1 - a0)) / height,
          r0 - r1,
        );

        // A profile may run in either direction.
        if (a1 < a0) normal.negate();
        normal.applyMatrix3(turned).normalize();

        return vertex(
          point,
          normal,
          ((index / around) * count) / (2 * scale),
          row / (2 * scale),
          stitch,
          paint,
          hold,
        );
      });
    };

    for (let row = 0; row < rows; row += perBand) {
      const next = Math.min(rows, row + perBand);
      const start = Math.floor(row);

      const middle =
        profile(spot(Math.min(rows, start + Math.max(1, perBand) / 2)))[0] *
        ((width + height) / 2) *
        (to - from);

      const count = Math.max(3, Math.round(middle / gauge / 2 / scale)) * 2 * scale;
      const paint = typeof color === "string" ? color : color(row / rows);
      const first = ring(row, count, paint);
      const second = ring(next, count, paint);

      for (let index = 0; index < around; index++)
        quad(body, first[index]!, first[index + 1]!, second[index + 1]!, second[index]!);
    }
  }

  /** An ellipsoid with its rounds centred on ±z, before turning. */
  function ball(size: Triple, piece: Piece & Place & { sides?: number }) {
    const [x, y, z] = size;
    const radius = Math.max(x, y);
    round({
      ...piece,
      width: x / radius,
      height: y / radius,
      profile: (t) => [radius * Math.sin(Math.PI * t), z * Math.cos(Math.PI * t)],
    });
  }

  /** A length of yarn along a line, with closed ends. */
  function strand({
    points,
    radius,
    color,
    hold,
    stitch = "ply",
    sides = 5,
    closed = false,
    loop,
    pattern = 7,
  }: Strand) {
    const count = points.length;

    const at = (index: number) =>
      points[closed ? (index + count) % count : Math.max(0, Math.min(count - 1, index))]!;

    const thick = (t: number) => (typeof radius === "number" ? radius : radius(t));
    const side = new Vector3();
    const forward = new Vector3();
    const up = new Vector3();
    let along = 0;
    const rings: number[][] = [];
    const last = closed ? count : count - 1;

    for (let index = 0; index <= last; index++) {
      forward.subVectors(at(index + 1), at(index - 1)).normalize();

      if (!index) side.set(Math.abs(forward.y) < 0.9 ? 0 : 1, Math.abs(forward.y) < 0.9 ? 1 : 0, 0);
      // Carry the frame along, so the strand does not twist between points.
      side.addScaledVector(forward, -side.dot(forward)).normalize();
      up.crossVectors(forward, side);

      if (index) along += at(index).distanceTo(at(index - 1));
      const t = index / last;
      const size = thick(t);
      const paint = typeof color === "string" ? color : color(t);
      rings.push(
        Array.from({ length: sides + 1 }, (_, corner) => {
          const angle = (corner / sides) * Math.PI * 2;

          const normal = side
            .clone()
            .multiplyScalar(Math.cos(angle))
            .addScaledVector(up, Math.sin(angle));

          return vertex(
            at(index).clone().addScaledVector(normal, size),
            normal,
            stitch === "ply"
              ? along / (size * pattern)
              : (corner / sides) * Math.max(1, Math.round((size * Math.PI) / gauge)),
            stitch === "ply" ? corner / sides : along / gauge / 2,
            stitch,
            paint,
            hold,
            // Loops are darker where they disappear in the fleece.
            loop ? 0.74 + 0.3 * Math.sin(t * Math.PI) : 1,
            loop,
          );
        }),
      );
    }

    function join(into: number[], every: number, skip: number) {
      for (let index = 0; index + every < rings.length; index += every)
        for (let corner = 0; corner < sides; corner += skip)
          quad(
            into,
            rings[index]![corner]!,
            rings[index]![corner + skip]!,
            rings[index + every]![corner + skip]!,
            rings[index + every]![corner]!,
          );
    }

    if (loop) {
      join(near, 1, 1);
      join(far, 2, 3);

      return;
    }

    join(body, 1, 1);

    if (closed) return;

    for (const [ring, outward] of [
      [rings[0]!, at(0).clone().sub(at(1)).normalize()],
      [
        rings[last]!,
        at(last)
          .clone()
          .sub(at(last - 1))
          .normalize(),
      ],
    ] as const) {
      const tip = at(ring === rings[0] ? 0 : last);
      const size = thick(ring === rings[0] ? 0 : 1);

      const middle = vertex(
        tip.clone().addScaledVector(outward, size * 0.6),
        outward,
        0,
        0,
        stitch === "ply" ? "felt" : stitch,
        typeof color === "string" ? color : color(ring === rings[0] ? 0 : 1),
        hold,
      );

      for (let corner = 0; corner < sides; corner++)
        triangle(body, ring[corner]!, ring[corner + 1]!, middle);
    }
  }

  const random = seeded(97);

  /** Covers an ellipsoid with standing loops of bouclé yarn. */
  function fleece({
    at,
    size,
    color,
    hold,
    spacing,
    loop,
    yarn: thickness,
    keep = () => true,
  }: {
    at: Triple;
    size: Triple;
    color: string;
    hold: Hold;
    spacing: number;
    loop: number;
    yarn: number;
    /** Leaves out loops by the direction they point in. */
    keep?: (direction: Vector3, point: Vector3) => boolean;
  }) {
    const mean = (size[0] * size[1] + size[1] * size[2] + size[0] * size[2]) / 3;
    const count = Math.round((mean * 4 * Math.PI) / spacing ** 2);
    const hsl = { h: 0, s: 0, l: 0 };
    new Color(color).getHSL(hsl);

    for (let index = 0; index < count; index++) {
      const height = 1 - (2 * (index + 0.5)) / count;
      const angle = index * 2.39996;
      const ringRadius = Math.sqrt(1 - height ** 2);

      const direction = new Vector3(
        Math.cos(angle) * ringRadius,
        height,
        Math.sin(angle) * ringRadius,
      );

      const point = new Vector3(...size).multiply(direction).add(new Vector3(...at));

      const normal = direction
        .clone()
        .divide(new Vector3(...size))
        .normalize();

      if (!keep(normal, point)) continue;

      const across = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
        .cross(normal)
        .normalize();

      const aside = new Vector3().crossVectors(normal, across);

      const lean = normal
        .clone()
        .addScaledVector(aside, (random() - 0.5) * 1.3)
        .normalize();

      const radius = loop * (0.8 + random() * 0.45);
      const curl = (random() - 0.5) * 1.1;

      const paint = `#${new Color()
        .setHSL(hsl.h, hsl.s, Math.min(0.97, hsl.l * (0.93 + random() * 0.12)))
        .getHexString()}`;

      strand({
        points: Array.from({ length: 9 }, (_, step) => {
          const turn = -0.45 + (step / 8) * (Math.PI + 0.9);

          return point
            .clone()
            .addScaledVector(across, Math.cos(turn) * radius)
            .addScaledVector(lean, (Math.sin(turn) + 0.12) * radius)
            .addScaledVector(aside, Math.cos(turn) * curl * radius);
        }),
        radius: thickness * (0.88 + random() * 0.24),
        sides: 6,
        color: paint,
        hold: typeof hold === "string" ? hold : () => hold(point.x, point.y, point.z),
        loop: normal,
      });
    }
  }

  function finish() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geometry.setAttribute("yarn", new Float32BufferAttribute(yarn, 3));
    geometry.setAttribute("fluff", new Float32BufferAttribute(fluff, 4));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));

    if (bones.length) {
      geometry.setAttribute("skinIndex", new Uint8BufferAttribute(skinIndex, 4));
      geometry.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
    }

    geometry.setIndex([...near, ...body, ...far]);
    const detail: Detail = { body: body.length, near: near.length, far: far.length };

    return { geometry, detail };
  }

  return { round, ball, strand, fleece, finish };
}

export type Sewing = ReturnType<typeof sewing>;
