import {
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  Group,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Mesh,
  type Object3D,
} from "three";
import { dealer, type FixedId } from "./layout.ts";
import { ball, box, part, rod, smooth, solid, type Paint, type Triple } from "./shapes.ts";

export type ModelId = FixedId | "yarn-ball" | "tree";

/** Children named "spin" turn around their own z axis while the farm runs. */
function spinning(mesh: Mesh, at: Triple) {
  mesh.name = "spin";
  mesh.position.set(...at);

  return mesh;
}

function group(...children: Object3D[]) {
  const result = new Group();
  result.add(...children);

  return result;
}

function spinningWheel() {
  const spokes = Array.from({ length: 4 }, (_, index) =>
    box("wood", [0.07, 1.6, 0.07], [0, 0, 0], [0, 0, (index * Math.PI) / 4]),
  );

  return group(
    solid([
      box("woodDark", [2.1, 0.14, 0.6], [0, 0.7, 0], [0, 0, 0.12]),
      rod("woodDark", 0.07, 0.8, [0.85, 0.4, 0.2]),
      rod("woodDark", 0.07, 0.8, [0.85, 0.4, -0.2]),
      rod("woodDark", 0.07, 0.6, [-0.85, 0.3, 0]),
      box("woodDark", [0.1, 1.1, 0.08], [0.4, 1.25, 0.26]),
      box("woodDark", [0.1, 1.1, 0.08], [0.4, 1.25, -0.26]),
      rod("wood", 0.06, 1.1, [-0.8, 1.1, 0]),
      ball("lavender", [0.24, 0.36, 0.24], [-0.8, 1.7, 0]),
    ]),
    spinning(
      solid([
        part(new TorusGeometry(0.8, 0.08, 8, 24), "wood"),
        rod("woodDark", 0.13, 0.4, [0, 0, 0], [Math.PI / 2, 0, 0]),
        ...spokes,
      ]),
      [0.4, 1.7, 0],
    ),
  );
}

/** A gable roof along z: two slabs meeting at the ridge. */
function roof(paint: Paint, width: number, depth: number, eaves: number, rise: number) {
  const slope = Math.atan2(rise, width / 2);
  const length = Math.hypot(width / 2, rise) + 0.35;

  return [1, -1].map((side) =>
    box(
      paint,
      [length, 0.18, depth],
      [side * (width / 4 + 0.08), eaves + rise / 2, 0],
      [0, 0, -side * slope],
    ),
  );
}

/** The triangle below a gable roof, as a three-sided prism. */
function gable(paint: Paint, width: number, depth: number, eaves: number, rise: number) {
  // A three-sided cylinder has its corner at radius 1, its base at 1/2 and is √3 wide.
  return part(new CylinderGeometry(1, 1, 1, 3), paint, {
    at: [0, eaves + rise / 3, 0],
    turn: [-Math.PI / 2, 0, 0],
    size: [width / Math.sqrt(3), depth, rise / 1.5],
  });
}

function yarnShop() {
  const stripes = Array.from({ length: 6 }, (_, index) =>
    box(
      index % 2 ? "cream" : "rose",
      [0.46, 0.08, 0.95],
      [-1.15 + index * 0.46, 1.75, 1.55],
      [0.45, 0, 0],
    ),
  );

  return solid([
    box("cream", [2.7, 2.2, 2.3], [0, 1.1, 0]),
    gable("cream", 2.7, 2.2, 2.2, 1.2),
    ...roof("lavender", 2.7, 2.7, 2.2, 1.2),
    box("woodDark", [0.7, 1.35, 0.1], [0.75, 0.68, 1.16]),
    ball("yellow", 0.05, [0.52, 0.7, 1.24]),
    box("wood", [1.35, 0.95, 0.08], [-0.45, 0.95, 1.15]),
    box("blue", [1.2, 0.8, 0.1], [-0.45, 0.95, 1.16]),
    ball("orange", 0.2, [-0.8, 0.78, 1.26]),
    ball("sage", 0.2, [-0.4, 0.78, 1.26]),
    ball("rose", 0.2, [0, 0.78, 1.26]),
    ...stripes,
    ball("orange", 0.36, [0, 2.75, 1.2]),
    part(new TorusGeometry(0.36, 0.05, 6, 16), "orangeDark", { at: [0, 2.75, 1.2] }),
  ]);
}

function fiberFarm() {
  const posts = [-2, -1, 0, 1, 2].map((x) => box("cream", [0.12, 0.8, 0.12], [x, 0.4, 2.9]));

  return solid([
    box("barn", [3, 2.1, 3], [0, 1.05, 0]),
    gable("barn", 3, 2.9, 2.1, 1.7),
    ...roof("woodDark", 3, 3.4, 2.1, 1.7),
    box("cream", [1.5, 1.6, 0.08], [0, 0.8, 1.52]),
    box("barn", [1.3, 1.45, 0.1], [0, 0.75, 1.53]),
    box("cream", [0.12, 1.85, 0.12], [0, 0.78, 1.55], [0, 0, 0.72]),
    box("cream", [0.12, 1.85, 0.12], [0, 0.78, 1.55], [0, 0, -0.72]),
    box("cream", [0.7, 0.7, 0.1], [0, 2.6, 1.48]),
    box("dark", [0.5, 0.5, 0.12], [0, 2.6, 1.49]),
    ...posts,
    box("cream", [4.2, 0.1, 0.06], [0, 0.62, 2.9]),
    box("cream", [4.2, 0.1, 0.06], [0, 0.32, 2.9]),
    rod("yellow", 0.45, 0.8, [1.55, 0.45, 2.1], [0, 0, Math.PI / 2]),
    ball("wool", [0.4, 0.34, 0.5], [-1.4, 0.55, 2.2]),
    ball("skin", 0.18, [-1.4, 0.7, 2.7]),
  ]);
}

function fiberMill() {
  const sails = Array.from({ length: 4 }, (_, index) => {
    const angle = (index * Math.PI) / 2;

    return [
      box(
        "woodDark",
        [0.09, 1.9, 0.07],
        [-Math.sin(angle) * 0.95, Math.cos(angle) * 0.95, 0],
        [0, 0, angle],
      ),
      box(
        "cream",
        [0.5, 1.35, 0.04],
        [
          -Math.sin(angle) * 1.15 + Math.cos(angle) * 0.24,
          Math.cos(angle) * 1.15 + Math.sin(angle) * 0.24,
          0.02,
        ],
        [0, 0, angle],
      ),
    ];
  }).flat();

  return group(
    solid([
      rod("stone", 1.6, 0.5, [0, 0.25, 0], [0, 0, 0], 1.5),
      rod("brick", 1.4, 3.1, [0, 2, 0], [0, 0, 0], 1),
      part(new TorusGeometry(1.24, 0.07, 6, 20), "brickDark", {
        at: [0, 1.75, 0],
        turn: [Math.PI / 2, 0, 0],
      }),
      part(new ConeGeometry(1.3, 1.3, 10), "sage", { at: [0, 4.2, 0] }),
      box("woodDark", [0.7, 1.3, 0.2], [0, 0.9, 1.33]),
      box("yellow", [0.42, 0.42, 0.16], [0, 2.3, 1.16]),
      rod("woodDark", 0.1, 0.8, [0, 3.3, 1.2], [Math.PI / 2, 0, 0]),
      ball("lavender", 0.36, [1.3, 0.36, 1.2]),
      ball("orange", 0.32, [1.75, 0.32, 0.75]),
      ball("rose", 0.3, [1.5, 0.75, 0.95]),
    ]),
    spinning(solid([...sails, ball("woodDark", 0.17, [0, 0, 0.05])]), [0, 3.3, 1.62]),
  );
}

function grannySquare() {
  const rings: [Paint, number][] = [
    ["lavender", 1.5],
    ["cream", 1.2],
    ["rose", 0.9],
    ["yellow", 0.6],
    ["orange", 0.3],
  ];

  return solid([
    rod("wood", 0.06, 2.1, [0.82, 1.05, 0]),
    rod("wood", 0.06, 2.1, [-0.82, 1.05, 0]),
    ...rings.map(([paint, size], index) =>
      box(paint, [size, size, 0.1 + index * 0.04], [0, 1.2, 0]),
    ),
  ]);
}

function scarf() {
  const bands = Array.from({ length: 7 }, (_, index) =>
    box(index % 2 ? "cream" : "barn", [0.55, 0.2, 0.12], [-0.25, 1.62 - index * 0.2, 0.12]),
  );

  return solid([
    rod("wood", 0.06, 1.8, [0.8, 0.9, 0]),
    rod("wood", 0.06, 1.8, [-0.8, 0.9, 0]),
    rod("wood", 0.06, 1.8, [0, 1.75, 0], [0, 0, Math.PI / 2]),
    ...bands,
    box("barn", [0.55, 0.14, 0.4], [-0.25, 1.83, 0]),
    box("barn", [0.55, 0.9, 0.12], [-0.25, 1.4, -0.14]),
    ...[-0.45, -0.25, -0.05].map((x) => rod("cream", 0.04, 0.22, [x, 0.25, 0.12])),
  ]);
}

function beanie() {
  return solid([
    rod("woodDark", 0.5, 0.9, [0, 0.45, 0], [0, 0, 0], 0.42),
    rod("curls", 0.4, 0.04, [0, 0.92, 0]),
    part(new SphereGeometry(0.6, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), "blue", {
      at: [0, 1.1, 0],
      size: [1, 1.15, 1],
    }),
    part(new TorusGeometry(0.58, 0.14, 8, 18), "cream", {
      at: [0, 1.1, 0],
      turn: [Math.PI / 2, 0, 0],
    }),
    ball("cream", 0.22, [0, 1.9, 0]),
  ]);
}

function sweater() {
  return solid([
    rod("woodDark", 0.45, 0.1, [0, 0.05, 0]),
    rod("wood", 0.06, 2.3, [0, 1.15, 0]),
    box("sage", [1.05, 1.2, 0.42], [0, 1.5, 0]),
    box("sage", [0.34, 1.15, 0.36], [0.7, 1.5, 0], [0, 0, 0.35]),
    box("sage", [0.34, 1.15, 0.36], [-0.7, 1.5, 0], [0, 0, -0.35]),
    box("cream", [1.07, 0.16, 0.44], [0, 1.75, 0]),
    box("cream", [1.07, 0.08, 0.44], [0, 1.5, 0]),
    box("leafDark", [1.08, 0.14, 0.45], [0, 0.95, 0]),
    part(new TorusGeometry(0.22, 0.08, 6, 14), "leafDark", {
      at: [0, 2.12, 0],
      turn: [Math.PI / 2, 0, 0],
    }),
  ]);
}

function blanket() {
  const paints: Paint[] = ["rose", "cream", "lavender", "yellow", "sage", "blue"];

  const patches = Array.from({ length: 16 }, (_, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4);

    return box(
      paints[(column + row * 2) % paints.length]!,
      [0.68, 0.1, 0.62],
      [(column - 1.5) * 0.7, 0.09, (row - 1.5) * 0.64],
    );
  });

  return solid([
    box("cream", [3, 0.08, 2.76], [0, 0.04, 0]),
    ...patches,
    rod("wood", 0.34, 0.4, [0.7, 0.32, -0.6], [0, 0, 0], 0.42),
    ball("orange", 0.24, [0.58, 0.6, -0.6]),
    ball("lavender", 0.24, [0.86, 0.6, -0.5]),
  ]);
}

function tapestry() {
  const rays = Array.from({ length: 5 }, (_, index) => {
    const angle = ((index - 2) * Math.PI) / 5;

    return box(
      "yellow",
      [0.1, 0.42, 0.1],
      [Math.sin(angle) * 0.72, 2.05 + Math.cos(angle) * 0.72, 0.07],
      [0, 0, -angle],
    );
  });

  return solid([
    rod("woodDark", 0.1, 3.5, [1.25, 1.75, 0]),
    rod("woodDark", 0.1, 3.5, [-1.25, 1.75, 0]),
    rod("woodDark", 0.09, 2.9, [0, 3.4, 0], [0, 0, Math.PI / 2]),
    box("cream", [2.2, 2.7, 0.08], [0, 2, 0]),
    box("lavender", [2, 2.5, 0.1], [0, 2, 0]),
    ball("orange", [0.42, 0.42, 0.08], [0, 2.05, 0.05]),
    ...rays,
    box("sage", [2, 0.75, 0.12], [0, 1.13, 0.01]),
    box("leafDark", [2, 0.35, 0.14], [0, 0.93, 0.01]),
    ...[-0.9, -0.54, -0.18, 0.18, 0.54, 0.9].map((x) => rod("rose", 0.05, 0.3, [x, 0.5, 0])),
  ]);
}

function yarnBall() {
  // Each winding lies on top of the previous one: first all around, then two bands.
  const windings: { radius: number; lanes: number; turn: Triple; paints: [Paint, Paint] }[] = [
    { radius: 1.8, lanes: 11, turn: [0.5, 0.5, 0], paints: ["orangeDark", "orange"] },
    { radius: 1.96, lanes: 6, turn: [1.75, 0.35, 0], paints: ["orange", "orangeDark"] },
    { radius: 2.1, lanes: 5, turn: [0.2, -0.95, 0], paints: ["orangeDark", "orange"] },
  ];

  const strands = windings.flatMap(({ radius, lanes, turn, paints }) =>
    Array.from({ length: lanes }, (_, index) => {
      const lane = (index - (lanes - 1) / 2) * 0.31;
      const strand = new TorusGeometry(Math.sqrt(radius ** 2 - lane ** 2), 0.165, 8, 56);
      strand.translate(0, 0, lane);

      return part(strand, paints[index % 2]!, { turn });
    }),
  );

  const tail = new TubeGeometry(
    new CatmullRomCurve3([
      new Vector3(0.6, -1.85, 0.9),
      new Vector3(1.6, -1.85, 1.9),
      new Vector3(2.9, -1.85, 1.6),
      new Vector3(3.3, -1.85, 2.6),
      new Vector3(2.5, -1.85, 3.1),
    ]),
    30,
    0.13,
    6,
  );

  return solid(
    [part(new SphereGeometry(1.84, 32, 20), "orangeDark"), ...strands, part(tail, "orange")],
    smooth,
  );
}

function tree() {
  return solid([
    rod("woodDark", 0.25, 1.6, [0, 0.8, 0], [0, 0, 0], 0.18),
    ball("leaf", [1.2, 1.1, 1.2], [0, 2.3, 0]),
    ball("leafDark", 0.8, [0.6, 1.9, 0.4]),
    ball("leaf", 0.75, [-0.5, 2.9, -0.2]),
  ]);
}

type Source = () => Object3D | Promise<Object3D>;

/**
 * Where each model comes from. Several sources are variants, dealt out at random. To
 * replace a model, return another object here: feet on y = 0, looking along +z, about
 * the same size (see docs/architecture.md).
 */
const sources: Record<ModelId, Source[]> = {
  "spinning-wheel": [spinningWheel],
  "yarn-shop": [yarnShop],
  "fiber-farm": [fiberFarm],
  "fiber-mill": [fiberMill],
  "granny-square": [grannySquare],
  scarf: [scarf],
  beanie: [beanie],
  sweater: [sweater],
  blanket: [blanket],
  tapestry: [tapestry],
  "yarn-ball": [yarnBall],
  tree: [tree],
};

/** Creates a copy of a model, a different variant each time while there are any left. */
export type Models = (id: ModelId) => Object3D;

/** Loads every variant once; copies share their geometry. */
export async function loadModels(): Promise<Models> {
  const loaded = new Map(
    await Promise.all(
      Object.entries(sources).map(
        async ([id, variants]) =>
          [
            id,
            dealer(await Promise.all(variants.map(async (load) => load())), Math.random),
          ] as const,
      ),
    ),
  );

  return (id) => loaded.get(id)!().clone();
}
