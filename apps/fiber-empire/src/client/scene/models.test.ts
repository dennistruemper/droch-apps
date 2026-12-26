import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3 } from "three";
import { expect, test } from "vitest";
import { loadModels, modelIds } from "./models.ts";

type Face = { corners: Vector3[]; normal: Vector3; depth: number; paint: string };

function faces(mesh: Mesh): Face[] {
  const position = mesh.geometry.getAttribute("position");
  const color = mesh.geometry.getAttribute("color");

  return Array.from({ length: position.count / 3 }, (_, index) => {
    const corner = (offset: number) =>
      new Vector3().fromBufferAttribute(position, index * 3 + offset);

    const a = corner(0);
    const b = corner(1);
    const c = corner(2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const paint = [color.getX(index * 3), color.getY(index * 3), color.getZ(index * 3)].join();

    return { corners: [a, b, c], normal, depth: normal.dot(a), paint };
  });
}

const cross = (a: Vector2, b: Vector2, c: Vector2) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** The middle of what two faces in one plane share, if it is large enough to see. */
function shared(first: Face, second: Face) {
  const across = first.corners[1]!.clone().sub(first.corners[0]!).normalize();
  const up = first.normal.clone().cross(across);
  const flat = (point: Vector3) => new Vector2(point.dot(across), point.dot(up));
  const cutter = second.corners.map(flat);
  let shape = first.corners.map(flat);

  for (const [index, from] of cutter.entries()) {
    const to = cutter[(index + 1) % 3]!;

    shape = shape.flatMap((point, at) => {
      const next = shape[(at + 1) % shape.length]!;
      const here = cross(from, to, point);
      const there = cross(from, to, next);
      const kept = here >= 0 ? [point] : [];

      return here >= 0 === there >= 0
        ? kept
        : [...kept, point.clone().lerp(next, here / (here - there))];
    });
  }

  const area = shape.reduce(
    (sum, point, at) => sum + point.cross(shape[(at + 1) % shape.length]!) / 2,
    0,
  );

  if (area < 0.0001) return null;

  const middle = shape
    .reduce((sum, point) => sum.add(point), new Vector2())
    .divideScalar(shape.length);

  return new Vector3()
    .addScaledVector(across, middle.x)
    .addScaledVector(up, middle.y)
    .addScaledVector(first.normal, first.depth);
}

/** Two colours in one plane flicker, as either may win for each pixel. */
function ties(mesh: Mesh) {
  // Nobody sees a model from below.
  const all = faces(mesh).filter(({ normal }) => normal.y > -0.9);

  const solid = new Mesh(mesh.geometry, new MeshBasicMaterial({ side: DoubleSide }));

  /** Right behind something, or inside it: then the next face is seen from its back. */
  const covered = (place: Vector3, normal: Vector3) => {
    const from = place.clone().addScaledVector(normal, 0.005);
    const next = new Raycaster(from, normal).intersectObject(solid)[0];

    return next !== undefined && (next.distance < 0.3 || next.face!.normal.dot(normal) > 0);
  };

  return all.flatMap((face, index) =>
    all
      .slice(index + 1)
      .filter(
        (other) =>
          other.paint !== face.paint &&
          Math.abs(other.depth - face.depth) < 0.004 &&
          other.normal.dot(face.normal) > 0.9999,
      )
      .flatMap((other) => shared(face, other) ?? [])
      .filter((place) => !covered(place, face.normal))
      .map((place) =>
        place
          .toArray()
          .map((value) => value.toFixed(2))
          .join(" "),
      ),
  );
}

test("no model has two colours in the same place", async () => {
  const models = await loadModels();

  const found = modelIds.flatMap((id) => {
    const places = new Set<string>();
    models(id).traverse((child) => {
      if (child instanceof Mesh) for (const place of ties(child)) places.add(place);
    });

    return places.size ? [`${id}: ${[...places].join(", ")}`] : [];
  });

  expect(found).toEqual([]);
});
