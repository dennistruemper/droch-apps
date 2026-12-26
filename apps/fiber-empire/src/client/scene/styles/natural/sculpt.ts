/**
 * Turns blended round shapes into one smooth skin. Every shape belongs to a bone and a
 * surface, so the skin also knows how strongly each bone and colour applies to it.
 */

export type Triple = readonly [number, number, number];

export type Surface = "coat" | "neck" | "cap" | "face" | "leg" | "ear";

export type Shape = {
  from: Triple;
  to: Triple;
  /** Thickness at both ends. */
  radius: readonly [number, number];
  bone: number;
  surface: Surface;
  /** Thickness of the wool growing on it; 0 is short hair. */
  wool?: number;
  /** Distance over which it melts into the shapes before it. */
  blend?: number;
  /** Squeezes the shape along a direction. */
  flat?: { along: Triple; by: number };
};

export type Sample = {
  bones: [number, number, number, number];
  weights: [number, number, number, number];
  surfaces: Record<Surface, number>;
  wool: number;
};

export type Skin = {
  positions: Float32Array;
  normals: Float32Array;
  index: Uint32Array;
  samples: Sample[];
  /** 1 in the open, less in folds such as between the legs. */
  open: Float32Array;
};

/** Grid lines along one axis: from, to, and the distance between them. */
export type Lines = readonly (readonly [number, number, number])[];

export type Body = ReturnType<typeof createBody>;

function lines(ranges: Lines, coarse: number) {
  const result: number[] = [];

  for (const [from, to, step] of ranges) {
    const count = Math.max(1, Math.round((to - from) / (step * coarse)));

    for (let index = result.length ? 1 : 0; index <= count; index++)
      result.push(from + ((to - from) * index) / count);
  }

  return Float64Array.from(result);
}

export function createBody(shapes: readonly Shape[]) {
  const parts = shapes.map(({ from, to, radius, blend = 0.08, flat }) => {
    const x = to[0] - from[0];
    const y = to[1] - from[1];
    const z = to[2] - from[2];
    const length = flat ? Math.hypot(...flat.along) : 1;

    return {
      ax: from[0],
      ay: from[1],
      az: from[2],
      x,
      y,
      z,
      square: x * x + y * y + z * z || 1,
      radius: radius[0],
      grow: radius[1] - radius[0],
      blend,
      stretch: flat ? 1 / flat.by - 1 : 0,
      fx: flat ? flat.along[0] / length : 0,
      fy: flat ? flat.along[1] / length : 0,
      fz: flat ? flat.along[2] / length : 0,
    };
  });

  type Part = (typeof parts)[number];

  const everything = parts.map((_, index) => index);

  function toPart(part: Part, px: number, py: number, pz: number) {
    let x = px - part.ax;
    let y = py - part.ay;
    let z = pz - part.az;
    let along = (x * part.x + y * part.y + z * part.z) / part.square;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    x -= along * part.x;
    y -= along * part.y;
    z -= along * part.z;
    const radius = part.radius + along * part.grow;

    if (!part.stretch) return Math.sqrt(x * x + y * y + z * z) - radius;
    const real = Math.sqrt(x * x + y * y + z * z);
    const squeeze = (x * part.fx + y * part.fy + z * part.fz) * part.stretch;
    x += squeeze * part.fx;
    y += squeeze * part.fy;
    z += squeeze * part.fz;
    const wide = Math.sqrt(x * x + y * y + z * z);

    return wide < 1e-6 ? -radius / (1 + part.stretch) : (1 - radius / wide) * real;
  }

  /** Signed distance to the skin: negative inside. */
  function distance(x: number, y: number, z: number, active: readonly number[] = everything) {
    let result = 1e3;

    for (const index of active) {
      const part = parts[index]!;
      const next = toPart(part, x, y, z);
      const mix = part.blend - Math.abs(result - next);
      result = Math.min(result, next) - (mix > 0 ? (mix * mix) / (4 * part.blend) : 0);
    }

    return result;
  }

  const near: number[] = [];
  const all = new Float64Array(parts.length);

  /** The shapes that matter close to a point. */
  function around(x: number, y: number, z: number, margin: number) {
    let least = Infinity;

    for (const [index, part] of parts.entries()) {
      const value = toPart(part, x, y, z);
      all[index] = value;

      if (value < least) least = value;
    }

    near.length = 0;

    for (let index = 0; index < all.length; index++)
      if (all[index]! < least + margin) near.push(index);

    return least;
  }

  const slope = { x: 0, y: 0, z: 0 };

  function gradient(x: number, y: number, z: number, active: readonly number[] = everything) {
    const e = 0.004;
    const a = distance(x + e, y - e, z - e, active);
    const b = distance(x - e, y - e, z + e, active);
    const c = distance(x - e, y + e, z - e, active);
    const d = distance(x + e, y + e, z + e, active);
    slope.x = a - b - c + d;
    slope.y = -a - b + c + d;
    slope.z = -a + b - c + d;
    const length = Math.hypot(slope.x, slope.y, slope.z) || 1;
    slope.x /= length;
    slope.y /= length;
    slope.z /= length;

    return slope;
  }

  const byBone = new Float64Array(1 + Math.max(...shapes.map(({ bone }) => bone)));

  /** Which bones move a point, and what covers it. */
  function sample(x: number, y: number, z: number): Sample {
    const least = around(x, y, z, 0.3);
    byBone.fill(0);
    const surfaces: Record<Surface, number> = { coat: 0, neck: 0, cap: 0, face: 0, leg: 0, ear: 0 };
    let wool = 0;
    let total = 0;

    for (const index of near) {
      const { bone, radius, surface, wool: thickness = 0 } = shapes[index]!;
      const far = all[index]! - least;
      // Thick parts bend over a longer stretch than thin ones.
      const soft = 0.018 + 0.16 * Math.min(0.4, (radius[0] + radius[1]) / 2);
      byBone[bone]! += Math.exp(-far / soft);
      const cover = Math.exp(-far / 0.014);
      surfaces[surface] += cover;
      wool += cover * thickness;
      total += cover;
    }

    const bones: Sample["bones"] = [0, 0, 0, 0];
    const weights: Sample["weights"] = [0, 0, 0, 0];

    for (let bone = 0; bone < byBone.length; bone++) {
      let weight = byBone[bone]!;
      let moved = bone;

      // Keeps the four strongest in order.
      for (let place = 0; place < 4 && weight > 0; place++) {
        if (weight <= weights[place]!) continue;
        [weight, weights[place]] = [weights[place]!, weight];
        [moved, bones[place]] = [bones[place]!, moved];
      }
    }

    const sum = weights[0] + weights[1] + weights[2] + weights[3];

    for (let place = 0; place < 4; place++) weights[place]! /= sum;

    for (const surface of ["coat", "neck", "cap", "face", "leg", "ear"] as const)
      surfaces[surface] /= total;

    return {
      bones,
      weights,
      surfaces,
      wool: wool / total,
    };
  }

  /** Moves a point onto the skin, or to a distance from it. */
  function snap(point: Triple, away = 0): Triple {
    let [x, y, z] = point;

    for (let step = 0; step < 6; step++) {
      const left = distance(x, y, z) - away;
      const { x: dx, y: dy, z: dz } = gradient(x, y, z);
      x -= dx * left;
      y -= dy * left;
      z -= dz * left;
    }

    return [x, y, z];
  }

  /**
   * Surface nets: one vertex in every grid cell the skin passes through, then moved onto
   * the exact skin. `coarse` above 1 makes a simpler skin for a distant view.
   */
  function skin(grid: { x: Lines; y: Lines; z: Lines }, coarse = 1): Skin {
    const xs = lines(grid.x, coarse);
    const ys = lines(grid.y, coarse);
    const zs = lines(grid.z, coarse);
    const nx = xs.length;
    const ny = ys.length;
    const nz = zs.length;
    const values = new Float32Array(nx * ny * nz);
    const at = (x: number, y: number, z: number) => x + nx * (y + ny * z);
    const block = 4;
    // Bodies are the same on both sides, so half of the grid is enough.
    const half = Math.ceil(nx / 2);

    // Whole blocks far from the skin need no exact distance.
    for (let bz = 0; bz < nz; bz += block)
      for (let by = 0; by < ny; by += block)
        for (let bx = 0; bx < half; bx += block) {
          const ex = Math.min(half, bx + block);
          const ey = Math.min(ny, by + block);
          const ez = Math.min(nz, bz + block);
          const hx = (xs[ex - 1]! - xs[bx]!) / 2;
          const hy = (ys[ey - 1]! - ys[by]!) / 2;
          const hz = (zs[ez - 1]! - zs[bz]!) / 2;
          const size = Math.hypot(hx, hy, hz);
          const least = around(xs[bx]! + hx, ys[by]! + hy, zs[bz]! + hz, size * 2 + 0.14);
          const active = Math.abs(least) > size * 1.2 + 0.06 ? null : [...near];

          for (let z = bz; z < ez; z++)
            for (let y = by; y < ey; y++)
              for (let x = bx; x < ex; x++) {
                const value = active ? distance(xs[x]!, ys[y]!, zs[z]!, active) : least;
                values[at(x, y, z)] = value;
                values[at(nx - 1 - x, y, z)] = value;
              }
        }

    const vertexOf = new Int32Array(values.length).fill(-1);
    const positions: number[] = [];
    const corner = new Float64Array(8);

    for (let z = 0; z < nz - 1; z++)
      for (let y = 0; y < ny - 1; y++)
        for (let x = 0; x < nx - 1; x++) {
          let inside = 0;

          for (let index = 0; index < 8; index++) {
            corner[index] = values[at(x + (index & 1), y + ((index >> 1) & 1), z + (index >> 2))]!;

            if (corner[index]! < 0) inside++;
          }

          if (inside === 0 || inside === 8) continue;
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let crossings = 0;

          for (let a = 0; a < 8; a++)
            for (const bit of [1, 2, 4]) {
              const b = a | bit;

              if (b === a || corner[a]! < 0 === corner[b]! < 0) continue;
              const share = corner[a]! / (corner[a]! - corner[b]!);
              sx += (a & 1) + (bit === 1 ? share : 0);
              sy += ((a >> 1) & 1) + (bit === 2 ? share : 0);
              sz += (a >> 2) + (bit === 4 ? share : 0);
              crossings++;
            }

          vertexOf[at(x, y, z)] = positions.length / 3;
          positions.push(
            xs[x]! + (sx / crossings) * (xs[x + 1]! - xs[x]!),
            ys[y]! + (sy / crossings) * (ys[y + 1]! - ys[y]!),
            zs[z]! + (sz / crossings) * (zs[z + 1]! - zs[z]!),
          );
        }

    const index: number[] = [];

    function quad(a: number, b: number, c: number, d: number, flip: boolean) {
      const [va, vb, vc, vd] = [vertexOf[a]!, vertexOf[b]!, vertexOf[c]!, vertexOf[d]!];

      if (flip) index.push(va, vc, vb, va, vd, vc);
      else index.push(va, vb, vc, va, vc, vd);
    }

    for (let z = 1; z < nz - 1; z++)
      for (let y = 1; y < ny - 1; y++)
        for (let x = 1; x < nx - 1; x++) {
          const here = at(x, y, z);
          const inside = values[here]! < 0;

          if (inside !== values[here + 1]! < 0)
            quad(here - nx - nx * ny, here - nx * ny, here, here - nx, !inside);

          if (inside !== values[here + nx]! < 0)
            quad(here - 1 - nx * ny, here - 1, here, here - nx * ny, !inside);

          if (inside !== values[here + nx * ny]! < 0)
            quad(here - 1 - nx, here - nx, here, here - 1, !inside);
        }

    const count = positions.length / 3;
    const normals = new Float32Array(positions.length);
    const open = new Float32Array(count);
    const samples: Sample[] = [];

    for (let vertex = 0; vertex < count; vertex++) {
      let x = positions[vertex * 3]!;
      let y = positions[vertex * 3 + 1]!;
      let z = positions[vertex * 3 + 2]!;
      const covering = sample(x, y, z);
      const active = [...near];

      let out = gradient(x, y, z, active);

      for (let step = 0; step < 2; step++) {
        const left = Math.max(-0.05, Math.min(0.05, distance(x, y, z, active)));
        x -= out.x * left;
        y -= out.y * left;
        z -= out.z * left;
      }

      // Wool hides the small error that one direction leaves.
      if (covering.wool < 0.8) out = gradient(x, y, z, active);
      const { x: dx, y: dy, z: dz } = out;
      positions[vertex * 3] = x;
      positions[vertex * 3 + 1] = y;
      positions[vertex * 3 + 2] = z;
      normals.set([dx, dy, dz], vertex * 3);
      samples.push(covering);
      let light = 1;

      for (const reach of [0.06, 0.18]) {
        const free = distance(x + dx * reach, y + dy * reach, z + dz * reach, active) / reach;
        light *= 0.55 + 0.45 * Math.max(0, Math.min(1, free));
      }

      open[vertex] = light;
    }

    return {
      positions: Float32Array.from(positions),
      normals,
      index: Uint32Array.from(index),
      samples,
      open,
    };
  }

  return { distance, gradient, sample, snap, skin };
}
