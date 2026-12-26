import { SphereGeometry, Group, TorusGeometry, type BufferGeometry, type Object3D } from "three";
import {
  ball,
  box,
  fleece,
  moved,
  part,
  rod,
  solid,
  sweep,
  type Paint,
  type Triple,
} from "../../shapes.ts";

/**
 * Sheep and alpacas as rigid parts in a joint hierarchy. `rig.ts` finds the joints by
 * name; the pose built here is how the animal stands at rest. See docs/architecture.md.
 */

/** A joint with its own shape; everything attached below it moves along. */
function joint(name: string, at: Triple, shapes: BufferGeometry[], ...children: Object3D[]) {
  const node = new Group();
  node.name = name;
  node.position.set(...at);

  if (shapes.length) node.add(solid(shapes));

  if (children.length) node.add(...children);

  return node;
}

function pitched(node: Object3D, pitch: number) {
  node.rotation.x = pitch;

  return node;
}

/** Shapes made for the left side, seen in a mirror. */
function mirrored(shapes: BufferGeometry[]) {
  for (const shape of shapes) {
    shape.scale(-1, 1, 1);

    // Mirroring turns the faces inside out; swapping two corners turns them back.
    for (const attribute of Object.values(shape.attributes))
      for (let corner = 0; corner < attribute.count; corner += 3)
        for (let axis = 0; axis < attribute.itemSize; axis++) {
          const value = attribute.getComponent(corner, axis);
          attribute.setComponent(corner, axis, attribute.getComponent(corner + 1, axis));
          attribute.setComponent(corner + 1, axis, value);
        }
  }

  return shapes;
}

type LegShape = {
  hip: Triple;
  upper: number;
  lower: number;
  /** Height of the lowest joint above the ground. */
  ankle: number;
  shapes: { upper: BufferGeometry[]; lower: BufferGeometry[]; foot: BufferGeometry[] };
};

/** Both legs of a pair share their geometry. */
function pair(name: "front" | "hind", { hip, upper, lower, ankle, shapes }: LegShape) {
  const left = joint(
    `${name}-left`,
    hip,
    shapes.upper,
    joint(
      `${name}-left-lower`,
      [0, -upper, 0],
      shapes.lower,
      joint(`${name}-left-foot`, [0, -lower, 0], shapes.foot),
    ),
  );

  const right = left.clone();
  right.traverse((node) => {
    node.name = node.name.replace("left", "right");
  });
  right.position.x = -hip[0];
  left.userData.ankle = right.userData.ankle = ankle;

  return [left, right];
}

/** An eye that faces outwards and a little ahead, and the lid that closes over it. */
function eye(side: 1 | -1, at: Triple, size: number, lid: Paint, white: boolean) {
  const facing = side * 1.02;

  const shapes = moved(
    [
      ball(white ? "snow" : "ink", size, [0, 0, 0]),
      ...(white ? [ball("ink", [size * 0.62, size * 0.68, size * 0.4], [0, 0, size * 0.72])] : []),
      ball("snow", size * 0.2, [-side * size * 0.3, size * 0.4, size * (white ? 1.02 : 0.78)]),
    ],
    at,
    [0, facing, 0],
  );

  const cap = joint(side > 0 ? "lid-left" : "lid-right", at, [
    part(new SphereGeometry(size * 1.22, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), lid),
  ]);

  cap.rotation.order = "YXZ";
  cap.rotation.y = facing;

  return { shapes, cap };
}

type SheepLook = {
  wool: Paint;
  /** The tuft on the head; without one the head is bare. */
  curls?: Paint;
  face: Paint;
  muzzle: Paint;
  legs: Paint;
  size?: number;
  head?: number;
  /** Thickness of the fleece. */
  fluff?: number;
  /** Tight curls, soft clumps or long locks. */
  coat?: "tight" | "soft" | "locks";
  horns?: boolean;
  /** Upright horns, a beard and a raised tail. */
  goat?: boolean;
  /** Woolly legs. */
  boots?: boolean;
  scarf?: Paint;
  young?: boolean;
};

const coats = {
  tight: { clumps: 104, clump: 0.135, locks: 1, core: 1.06 },
  soft: { clumps: 58, clump: 0.2, locks: 1, core: 1 },
  locks: { clumps: 74, clump: 0.155, locks: 1.75, core: 1.02 },
};

/** A horn that curls back, down and forward again beside the cheek. */
function horn() {
  const turns = 15;

  return sweep(
    "horn",
    Array.from({ length: turns + 1 }, (_, index) => {
      const share = index / turns;
      const angle = 1 + share * 5;
      const radius = 0.215 - share * 0.075;

      return {
        at: [
          0.1 + share * 0.27,
          -0.02 + Math.sin(angle) * radius,
          -0.12 + Math.cos(angle) * radius,
        ] as const,
        radius: (0.092 * (1 - share) + 0.016) * (index % 2 ? 1.1 : 0.94),
        paint: index % 2 ? ("horn" as const) : ("hornDark" as const),
      };
    }),
    7,
  );
}

/** A horn that rises from the forehead and bends back. */
const goatHorn = () =>
  sweep(
    "horn",
    Array.from({ length: 8 }, (_, index) => {
      const share = index / 7;

      return {
        at: [
          0.07 + share * 0.13,
          0.13 + Math.sin(share * 1.9) * 0.42,
          0.04 - share * share * 0.42,
        ] as const,
        radius: 0.055 * (1 - share) + 0.012,
        paint: index % 2 ? ("horn" as const) : ("hornDark" as const),
      };
    }),
    7,
  );

function sheepHead(look: SheepLook) {
  const { face, muzzle, curls } = look;
  const dark = face === "coal" || face === "cocoaDark";

  const eyes = ([1, -1] as const).map((side) =>
    eye(side, [side * 0.138, 0.055, 0.2], 0.052, face, dark),
  );

  const shapes = [
    sweep(face, [
      { at: [0, -0.01, -0.12], radius: [0.11, 0.12] },
      { at: [0, 0.01, -0.02], radius: [0.165, 0.175] },
      { at: [0, 0.01, 0.12], radius: [0.172, 0.165] },
      { at: [0, -0.008, 0.24], radius: [0.144, 0.138] },
      { at: [0, -0.028, 0.33], radius: [0.121, 0.113], paint: muzzle },
      { at: [0, -0.04, 0.41], radius: [0.114, 0.098], paint: muzzle },
      { at: [0, -0.042, 0.465], radius: [0.076, 0.062], paint: muzzle },
    ]),
    part(new SphereGeometry(1, 5, 3), dark ? "coalLight" : "blush", {
      at: [0, -0.02, 0.462],
      size: [0.05, 0.026, 0.02],
    }),
    ...[1, -1].map((side) => ball("ink", [0.011, 0.017, 0.012], [side * 0.05, -0.03, 0.464], 0)),
    ...eyes.flatMap(({ shapes: parts }) => parts),
  ];

  if (curls)
    shapes.push(
      ...fleece(curls, {
        at: [0, 0.1, -0.06],
        size: [0.15, 0.12, 0.15],
        clumps: 26,
        clump: 0.085,
        bare: ({ y }) => y < -0.35,
        seed: 5,
      }),
      ...fleece(curls, {
        at: [0, 0.18, 0.08],
        size: [0.07, 0.05, 0.05],
        clumps: 9,
        clump: 0.06,
        seed: 6,
      }),
    );

  if (look.horns) shapes.push(horn(), ...mirrored([horn()]));

  if (look.goat) shapes.push(goatHorn(), ...mirrored([goatHorn()]));

  const jaw = joint(
    "jaw",
    [0, -0.085, 0.09],
    [
      ...(look.goat
        ? fleece(look.wool, {
            at: [0, -0.12, 0.27],
            size: [0.035, 0.1, 0.035],
            clumps: 10,
            clump: 0.05,
            locks: 1.6,
            seed: 12,
          })
        : []),
      sweep(
        face,
        [
          { at: [0, -0.01, -0.02], radius: [0.105, 0.055] },
          { at: [0, -0.034, 0.12], radius: [0.09, 0.05] },
          { at: [0, -0.036, 0.25], radius: [0.078, 0.038], paint: muzzle },
          { at: [0, -0.026, 0.35], radius: [0.068, 0.03], paint: muzzle },
          { at: [0, -0.016, 0.385], radius: [0.04, 0.016], paint: muzzle },
        ],
        7,
      ),
      ball("ink", [0.06, 0.012, 0.12], [0, 0.012, 0.235]),
    ],
  );

  const ear = () => [
    sweep(
      face,
      [
        { at: [0, 0, -0.01], radius: 0.03 },
        { at: [0, 0.01, 0.08], radius: [0.068, 0.026] },
        { at: [0, 0.002, 0.17], radius: [0.066, 0.02] },
        { at: [0, -0.02, 0.27], radius: [0.012, 0.008] },
      ],
      6,
    ),
    ball("blush", [0.044, 0.016, 0.085], [0, -0.012, 0.12]),
  ];

  // Built along z and then turned outwards; the inside of the ear faces down and ahead.
  const ears = ([1, -1] as const).map((side) => {
    const shapesOfEar = moved(ear(), [0, 0, 0], [0.18, 0, side * 0.9]);

    const node = joint(
      side > 0 ? "ear-left" : "ear-right",
      [side * 0.15, look.horns ? 0.02 : 0.06, look.horns ? 0.07 : -0.02],
      moved(shapesOfEar, [0, 0, 0], [0, side * 1.45, 0]),
    );

    return node;
  });

  const mouth = joint("mouth", [0, -0.12, 0.45], []);
  const head = joint("head", [0, 0, 0], shapes, jaw, mouth, ...ears, ...eyes.map(({ cap }) => cap));
  head.scale.setScalar(look.head ?? 1);

  return head;
}

function scarfOn(neck: Object3D, paint: Paint, at: Triple, radius: number, tilt: number) {
  neck.add(
    solid([
      part(new TorusGeometry(radius, radius * 0.27, 6, 14), paint, { at, turn: [tilt, 0, 0] }),
      part(new TorusGeometry(radius * 0.96, radius * 0.24, 6, 14), paint, {
        at: [at[0], at[1], at[2] - radius * 0.32],
        turn: [tilt + 0.16, 0.08, 0],
      }),
    ]),
    // The loose ends always hang straight down.
    joint(
      "dangle",
      [radius * 0.45, at[1] - radius * 0.72, at[2] + 0.06],
      [
        ball(paint, radius * 0.36, [0, 0, 0]),
        box(paint, [0.13, 0.27, 0.05], [0.03, -0.15, 0.01], [0, 0, 0.14]),
        box("cream", [0.132, 0.04, 0.054], [0.045, -0.22, 0.01], [0, 0, 0.14]),
        box(paint, [0.12, 0.2, 0.05], [-0.06, -0.11, -0.02], [0, 0, -0.22]),
        ...[-0.04, 0, 0.04].map((x) => rod("cream", 0.012, 0.07, [0.055 + x, -0.31, 0.01])),
      ],
    ),
  );
}

function sheepModel(look: SheepLook) {
  const { wool, fluff = 1, size = 1, legs, young } = look;
  const coat = coats[look.coat ?? "soft"];
  const core = coat.core * fluff;
  const skinny = young ? 1.12 : 1;

  const body = joint(
    "body",
    [0, young ? 1 : 0.95, 0],
    [
      ...fleece(wool, {
        at: [0, 0, 0],
        size: [0.39 * core, 0.37 * core, (young ? 0.5 : 0.6) * core],
        clumps: Math.round(coat.clumps * fluff),
        clump: coat.clump * Math.sqrt(fluff),
        locks: coat.locks,
        seed: 3,
      }),
    ],
  );

  const woolly = (at: Triple, radii: Triple, seed: number, clumps = 16, clump = 0.09) =>
    fleece(wool, { at, size: radii, clumps, clump, seed });

  const foot = [
    ...[1, -1].map((side) =>
      sweep(
        "hoof",
        [
          { at: [side * 0.027, 0.02, 0.005], radius: [0.03, 0.045] },
          { at: [side * 0.031, -0.05, 0.022], radius: [0.033, 0.06] },
          { at: [side * 0.032, -0.1, 0.034], radius: [0.036, 0.07] },
        ],
        6,
      ),
    ),
    ball(legs, [0.052, 0.045, 0.055], [0, 0.012, 0]),
  ];

  const shin = (length: number) => [
    sweep(legs, [
      { at: [0, 0.05, 0], radius: [0.05 * skinny, 0.052 * skinny] },
      { at: [0, 0, 0], radius: [0.062 * skinny, 0.066 * skinny] },
      { at: [0, -0.07, 0], radius: [0.048 * skinny, 0.05 * skinny] },
      { at: [0, -length * 0.75, 0], radius: [0.041 * skinny, 0.043 * skinny] },
      { at: [0, -length, 0], radius: [0.053 * skinny, 0.054 * skinny] },
    ]),
    ...(look.boots ? woolly([0, -0.1, 0], [0.06, 0.12, 0.06], 12, 18, 0.06) : []),
  ];

  const front = pair("front", {
    hip: [0.2 * Math.sqrt(fluff), -0.19, 0.33],
    upper: 0.33,
    lower: 0.34,
    ankle: 0.1,
    shapes: {
      upper: [
        sweep(legs, [
          { at: [0, -0.1, 0], radius: 0.085 },
          { at: [0, -0.33, 0], radius: 0.058 },
        ]),
        ...woolly([0, -0.1, 0], [0.09, 0.15, 0.11], 7),
      ],
      lower: shin(0.34),
      foot,
    },
  });

  const hind = pair("hind", {
    hip: [0.2 * Math.sqrt(fluff), -0.17, young ? -0.28 : -0.36],
    upper: 0.34,
    lower: 0.36,
    ankle: 0.1,
    shapes: {
      upper: [
        sweep(legs, [
          { at: [0, -0.1, 0], radius: [0.09, 0.11] },
          { at: [0, -0.34, 0], radius: 0.06 },
        ]),
        ...woolly([0, -0.09, 0], [0.11, 0.17, 0.15], 8),
      ],
      lower: shin(0.36),
      foot,
    },
  });

  const head = sheepHead(look);
  head.position.set(0, 0.02, 0.27);

  const upperNeck = joint(
    "neck-upper",
    [0, 0, 0.29],
    woolly([0, -0.02, 0.1], [0.13, 0.15, 0.17], 10, 26, 0.099),
    head,
  );

  const neck = joint(
    "neck",
    [0, 0.02, 0.38 + (fluff - 1) * 0.7],
    woolly([0, -0.02, 0.12], [0.2, 0.22, 0.22], 9, 30, 0.13),
    upperNeck,
  );

  pitched(neck, -0.55);
  pitched(upperNeck, -0.25);
  pitched(head, 0.95);

  if (look.scarf) scarfOn(neck, look.scarf, [0, -0.01, 0.34], 0.29, 0);

  const tail = joint(
    "tail",
    [0, 0.1, (young ? -0.5 : -0.6) * core],
    [
      ...fleece(wool, {
        at: look.goat ? [0, 0.1, -0.05] : [0, -0.07, -0.08],
        size: [0.07, 0.13, 0.07],
        clumps: 14,
        clump: 0.075,
        seed: 11,
      }),
    ],
  );

  body.add(neck, tail, ...front, ...hind);
  body.scale.setScalar(size);
  body.position.y *= size;

  return joint("", [0, 0, 0], [], body);
}

const flock: SheepLook[] = [
  // The classic cream sheep.
  { wool: "wool", curls: "curls", face: "skin", muzzle: "wool", legs: "coal" },
  // Black-faced, with a short tight fleece and a bare head.
  { wool: "snow", face: "coal", muzzle: "coal", legs: "coal", coat: "tight" },
  // The ram.
  {
    wool: "oat",
    curls: "oat",
    face: "skin",
    muzzle: "cream",
    legs: "cocoaDark",
    horns: true,
    size: 1.14,
    coat: "locks",
  },
  { wool: "cocoa", curls: "cocoaDark", face: "cocoaDark", muzzle: "cocoa", legs: "coal" },
  // The lamb: long legs, big head.
  {
    wool: "snow",
    curls: "snow",
    face: "skin",
    muzzle: "cream",
    legs: "skin",
    size: 0.66,
    head: 1.32,
    coat: "tight",
    young: true,
  },
  // Black face below a white woolly cap, with woolly boots.
  { wool: "wool", curls: "wool", face: "coal", muzzle: "coalLight", legs: "coal", boots: true },
  // The big grey one with a scarf.
  {
    wool: "ashLight",
    curls: "ash",
    face: "skin",
    muzzle: "cream",
    legs: "coal",
    fluff: 1.2,
    scarf: "barn",
  },
];

type AlpacaLook = {
  coat: Paint;
  /** Neck and head, when they differ from the body. */
  neck?: Paint;
  muzzle: Paint;
  tuft: Paint;
  /** Size of the hair on the head. */
  mop?: number;
  size?: number;
  scarf?: Paint;
  /** A striped blanket on the back. */
  blanket?: [Paint, Paint];
  shaggy?: boolean;
  young?: boolean;
};

function alpacaHead(look: AlpacaLook) {
  const { coat, neck = coat, muzzle, tuft, mop = 1 } = look;
  const dark = neck === "cocoaDark";

  const eyes = ([1, -1] as const).map((side) =>
    eye(side, [side * 0.128, 0.065, 0.15], 0.054, neck, dark),
  );

  const shapes = [
    sweep(neck, [
      { at: [0, 0, -0.14], radius: [0.1, 0.11] },
      { at: [0, 0.015, -0.04], radius: [0.16, 0.165] },
      { at: [0, 0.01, 0.09], radius: [0.158, 0.15] },
      { at: [0, -0.02, 0.19], radius: [0.108, 0.105], paint: muzzle },
      { at: [0, -0.035, 0.29], radius: [0.088, 0.075], paint: muzzle },
      { at: [0, -0.036, 0.36], radius: [0.076, 0.06], paint: muzzle },
      { at: [0, -0.034, 0.395], radius: [0.042, 0.034], paint: muzzle },
    ]),
    // The split upper lip.
    ...[1, -1].map((side) => ball(muzzle, [0.036, 0.036, 0.04], [side * 0.03, -0.055, 0.365])),
    ball("coalLight", [0.034, 0.016, 0.016], [0, -0.008, 0.388]),
    ...[1, -1].map((side) => ball("ink", [0.01, 0.017, 0.014], [side * 0.034, -0.012, 0.392], 0)),
    ...eyes.flatMap(({ shapes: parts }) => parts),
    // Fluffy cheeks.
    ...[1, -1].flatMap((side) =>
      fleece(neck, {
        at: [side * 0.09, -0.06, -0.02],
        size: [0.06, 0.09, 0.08],
        clumps: 9,
        clump: 0.065,
        seed: 21,
      }),
    ),
    ...fleece(tuft, {
      at: [0, 0.14 + mop * 0.03, 0.0],
      size: [0.11 * mop, 0.09 * mop, 0.11 * mop],
      clumps: 24,
      clump: 0.08 * mop,
      locks: mop > 1.2 ? 1.35 : 1,
      seed: 22,
    }),
  ];

  const jaw = joint(
    "jaw",
    [0, -0.075, 0.07],
    [
      sweep(
        muzzle,
        [
          { at: [0, -0.005, -0.02], radius: [0.09, 0.05] },
          { at: [0, -0.028, 0.1], radius: [0.076, 0.043] },
          { at: [0, -0.03, 0.2], radius: [0.062, 0.032] },
          { at: [0, -0.022, 0.285], radius: [0.05, 0.024] },
          { at: [0, -0.014, 0.31], radius: [0.028, 0.012] },
        ],
        7,
      ),
      ball("ink", [0.045, 0.01, 0.09], [0, 0.01, 0.19]),
    ],
  );

  // Tall spear-shaped ears that bend inwards at the tip.
  const ears = ([1, -1] as const).map((side) => {
    const shape = [
      sweep(
        neck,
        [
          { at: [0, -0.02, 0], radius: [0.03, 0.025] },
          { at: [side * 0.012, 0.09, -0.005], radius: [0.056, 0.028] },
          { at: [side * 0.012, 0.19, 0], radius: [0.048, 0.022] },
          { at: [-side * 0.02, 0.31, 0.02], radius: [0.008, 0.006] },
        ],
        6,
      ),
      ball("blush", [0.032, 0.09, 0.014], [side * 0.012, 0.13, 0.022]),
    ];

    return joint(
      side > 0 ? "ear-left" : "ear-right",
      [side * 0.12, 0.13, -0.05],
      moved(shape, [0, 0, 0], [-0.1, side * 0.35, -side * 0.24]),
    );
  });

  const mouth = joint("mouth", [0, -0.1, 0.36], []);

  return joint("head", [0, 0, 0], shapes, jaw, mouth, ...ears, ...eyes.map(({ cap }) => cap));
}

/** A striped blanket: bands that lie over the back and hang down both sides. */
function saddle(paints: [Paint, Paint]) {
  const bands = [-0.27, -0.18, -0.09, 0, 0.09, 0.18, 0.27];
  const steps = 13;

  return bands.flatMap((z, band) => {
    const bulge = 1 - z ** 2 * 0.5;
    const paint = paints[band % 2]!;

    const outline = Array.from({ length: steps }, (_, index) => {
      const angle = ((index / (steps - 1)) * 2 - 1) * 1.9;

      return [Math.sin(angle) * 0.475 * bulge, Math.cos(angle) * 0.47 * bulge, angle] as const;
    });

    const cloth = outline.slice(1).map(([x, y, angle], index) => {
      const [lastX, lastY, lastAngle] = outline[index]!;

      return box(
        paint,
        [Math.hypot(x - lastX, y - lastY) * 1.12, 0.05, 0.094],
        [(x + lastX) / 2, (y + lastY) / 2, z],
        [0, 0, -(angle + lastAngle) / 2],
      );
    });

    const fringe = [outline[0]!, outline.at(-1)!].map(([x, y]) =>
      rod("cream", 0.02, 0.1, [x, y - 0.05, z], [0, 0, 0], 0.012),
    );

    return [...cloth, ...fringe];
  });
}

function alpacaModel(look: AlpacaLook) {
  const { coat, neck = coat, size = 1, shaggy, young } = look;
  const locks = shaggy ? 1.9 : 1;

  const wool = (
    paint: Paint,
    at: Triple,
    radii: Triple,
    clumps: number,
    clump: number,
    seed: number,
  ) => fleece(paint, { at, size: radii, clumps, clump, locks, seed });

  const body = joint(
    "body",
    [0, 1.2, 0],
    [
      ...fleece(coat, {
        at: [0, 0, 0],
        size: [0.35, 0.36, young ? 0.5 : 0.58],
        clumps: shaggy ? 84 : 72,
        clump: 0.155,
        locks,
        seed: 13,
        bare: look.blanket && (({ y, z }) => y > -0.2 && Math.abs(z) < 0.45),
      }),
      ...(look.blanket ? saddle(look.blanket) : []),
    ],
  );

  // Two soft toes with nails instead of hooves.
  const foot = [
    ...[1, -1].flatMap((side) => [
      sweep(
        coat,
        [
          { at: [side * 0.03, 0.03, 0], radius: [0.035, 0.05] },
          { at: [side * 0.035, -0.045, 0.025], radius: [0.036, 0.07] },
          { at: [side * 0.036, -0.09, 0.035], radius: [0.036, 0.078] },
        ],
        6,
      ),
      ball("hoof", [0.022, 0.022, 0.035], [side * 0.037, -0.062, 0.105], 0),
    ]),
  ];

  const shin = (length: number, seed: number) => [
    sweep(coat, [
      { at: [0, 0.04, 0], radius: 0.07 },
      { at: [0, -0.05, 0], radius: 0.066 },
      { at: [0, -length * 0.7, 0], radius: 0.05 },
      { at: [0, -length, 0], radius: 0.056 },
    ]),
    ...wool(coat, [0, -length * 0.36, 0], [0.066, length * 0.3, 0.07], 22, 0.062, seed),
  ];

  const front = pair("front", {
    hip: [0.18, -0.2, 0.36],
    upper: 0.46,
    lower: 0.47,
    ankle: 0.09,
    shapes: {
      upper: wool(coat, [0, -0.2, 0], [0.1, 0.25, 0.115], 26, 0.085, 14),
      lower: shin(0.47, 15),
      foot,
    },
  });

  const hind = pair("hind", {
    hip: [0.18, -0.18, young ? -0.3 : -0.38],
    upper: 0.47,
    lower: 0.49,
    ankle: 0.09,
    shapes: {
      upper: wool(coat, [0, -0.18, 0], [0.125, 0.27, 0.16], 28, 0.099, 16),
      lower: shin(0.49, 17),
      foot,
    },
  });

  const head = alpacaHead(look);
  head.position.set(0, 0.03, 0.44);

  if (young) head.scale.setScalar(1.25);

  const upperNeck = joint(
    "neck-upper",
    [0, 0, 0.48],
    [
      sweep(neck, [
        { at: [0, 0, -0.05], radius: 0.13 },
        { at: [0, 0, 0.42], radius: 0.11 },
      ]),
      ...wool(neck, [0, 0, 0.18], [0.115, 0.125, 0.25], 34, 0.082, 18),
    ],
    head,
  );

  const lowerNeck = joint(
    "neck",
    [0, 0.08, 0.42],
    [
      ...wool(neck, [0, -0.02, 0.24], [0.14, 0.155, 0.3], 36, 0.099, 19),
      ...wool(coat, [0, -0.04, 0.02], [0.22, 0.22, 0.2], 26, 0.12, 20),
    ],
    upperNeck,
  );

  pitched(lowerNeck, -1.05);
  pitched(upperNeck, -0.32);
  pitched(head, 1.42);

  if (look.scarf) scarfOn(lowerNeck, look.scarf, [0, -0.01, 0.42], 0.215, 0);

  const tail = joint(
    "tail",
    [0, 0.12, young ? -0.54 : -0.62],
    [
      ...fleece(coat, {
        at: [0, -0.12, -0.07],
        size: [0.07, 0.15, 0.07],
        clumps: 16,
        clump: 0.085,
        locks: 1.3,
        seed: 24,
      }),
    ],
  );

  body.add(lowerNeck, tail, ...front, ...hind);
  body.scale.setScalar(size);
  body.position.y *= size;

  return joint("", [0, 0, 0], [], body);
}

const herd: AlpacaLook[] = [
  { coat: "alpaca", muzzle: "alpacaLight", tuft: "alpacaLight", scarf: "rose" },
  // Long white locks.
  { coat: "snow", muzzle: "alpacaLight", tuft: "snow", mop: 1.5, shaggy: true },
  { coat: "cocoaDark", muzzle: "cocoa", tuft: "cocoaDark", mop: 1.3 },
  { coat: "cocoa", neck: "wool", muzzle: "wool", tuft: "cocoa", blanket: ["barn", "yellow"] },
  { coat: "ash", muzzle: "ashLight", tuft: "ashLight", mop: 1.35, scarf: "yellow" },
  // The baby.
  { coat: "oat", muzzle: "snow", tuft: "snow", mop: 1.2, size: 0.62, young: true },
];

const trip: SheepLook[] = [
  { wool: "snow", face: "cream", muzzle: "blush", legs: "cream", fluff: 0.88, coat: "locks" },
  { wool: "ashLight", face: "ash", muzzle: "ashLight", legs: "coal", fluff: 0.92, coat: "locks" },
  {
    wool: "cocoa",
    face: "cocoaDark",
    muzzle: "cream",
    legs: "coal",
    fluff: 0.86,
    coat: "locks",
    size: 1.06,
  },
  // The kid.
  {
    wool: "oat",
    face: "alpacaLight",
    muzzle: "cream",
    legs: "oat",
    size: 0.7,
    head: 1.2,
    coat: "tight",
    young: true,
  },
];

export const goats = trip.map((look) => () => sheepModel({ ...look, goat: true }));

export const sheep = flock.map((look) => () => sheepModel(look));

export const alpacas = herd.map((look) => () => alpacaModel(look));
