import type { Lines, Shape, Triple } from "./sculpt.ts";

/**
 * Skeletons and body shapes of the two species, standing on y = 0 and facing +z. The
 * numbers are sizes of a grown animal; smaller ones are scaled when they are built.
 */

const legIds = ["FL", "FR", "HL", "HR"] as const;

export type LegId = (typeof legIds)[number];

const trunk = {
  hips: null,
  spine: "hips",
  chest: "spine",
  neck1: "chest",
  neck2: "neck1",
  neck3: "neck2",
  head: "neck3",
  jaw: "head",
  /** At the lips; also holds the blades of grass between them. */
  bite: "head",
  earL: "head",
  earR: "head",
  lidL: "head",
  lidR: "head",
  tail1: "hips",
  tail2: "tail1",
} as const;

type TrunkBone = keyof typeof trunk;

type LegBone = "upper" | "lower" | "cannon" | "hoof";

export type BoneName = TrunkBone | `${LegBone}${LegId}`;

function legParents(leg: LegId): [BoneName, BoneName][] {
  return [
    [`upper${leg}`, leg.startsWith("F") ? "chest" : "hips"],
    [`lower${leg}`, `upper${leg}`],
    [`cannon${leg}`, `lower${leg}`],
    [`hoof${leg}`, `cannon${leg}`],
  ];
}

/** Every bone with its parent, parents first. */
export const boneParents = new Map<BoneName, BoneName | null>([
  ...Object.entries(trunk).map(([bone, parent]): [BoneName, BoneName | null] => [
    // SAFETY: Object.entries widens the keys of the constant above to string.
    bone as TrunkBone,
    parent,
  ]),
  ...legIds.flatMap(legParents),
]);

export const boneNames = [...boneParents.keys()];

export const boneIndex = (name: BoneName) => boneNames.indexOf(name);

/** Direction in which an eye looks; `side` is 1 for the animal's left. */
export const eyeDirection = (side: number): Triple => [side * 0.86, 0.2, 0.47];

export type Eye = { at: Triple; radius: number; side: number };

export type Ear = {
  side: number;
  path: [Triple, Triple, Triple];
  /** Where the open side points. */
  front: Triple;
  width: number;
};

export type Plan = {
  joints: Map<BoneName, Triple>;
  shapes: Shape[];
  eyes: Eye[];
  ears: Ear[];
  nostrils: Triple[];
  mouth: Triple[];
  hooves: { bone: BoneName; at: Triple; size: number }[];
  /** Places a point given in the coordinates of the head. */
  onHead: (x: number, y: number, z: number) => Triple;
  headSize: number;
  /** Where a scarf goes around the neck. */
  collar: { at: Triple; axis: Triple };
  grid: { x: Lines; y: Lines; z: Lines };
  woolLength: number;
};

export type Proportions = {
  /** Wool on the forehead; 0 leaves the head bare. */
  cap: number;
  girth: number;
  leg: number;
  head: number;
  /** Extra fleece on the neck and legs. */
  shaggy: boolean;
};

const sides = [1, -1] as const;

const mid = (a: Triple, b: Triple, share = 0.5): Triple => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
];

function headFrame(atlas: Triple, tilt: number, size: number) {
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);

  return (x: number, y: number, z: number): Triple => [
    atlas[0] + x * size,
    atlas[1] + (y * cos - z * sin) * size,
    atlas[2] + (y * sin + z * cos) * size,
  ];
}

type Leg = {
  /** Shoulder or hip, elbow or stifle, knee or hock, fetlock, toe; for the left side. */
  points: [Triple, Triple, Triple, Triple, Triple];
  radius: { upper: [number, number]; lower: [number, number]; cannon: [number, number] };
  wool: [number, number, number];
  /** Bump of the knee, or the point of the hock behind the joint. */
  knob: { at: Triple; radius: number };
};

function addLeg(
  plan: Pick<Plan, "joints" | "shapes" | "hooves">,
  end: "F" | "H",
  leg: Leg,
  hoof: number,
) {
  for (const side of sides) {
    const id: LegId = `${end}${side === 1 ? "L" : "R"}`;
    const flip = ([x, y, z]: Triple): Triple => [x * side, y, z];
    const [top, bend, knee, fetlock, toe] = leg.points;
    const names = [`upper${id}`, `lower${id}`, `cannon${id}`, `hoof${id}`] as const;

    for (const [index, point] of [top, bend, knee, fetlock].entries())
      plan.joints.set(names[index]!, flip(point));

    plan.shapes.push(
      {
        from: flip(top),
        to: flip(bend),
        radius: leg.radius.upper,
        bone: boneIndex(names[0]),
        surface: "coat",
        wool: leg.wool[0],
        blend: 0.12,
      },
      {
        from: flip(bend),
        to: flip(knee),
        radius: leg.radius.lower,
        bone: boneIndex(names[1]),
        surface: leg.wool[1] > 0.5 ? "coat" : "leg",
        wool: leg.wool[1],
        blend: 0.07,
      },
      {
        from: flip(knee),
        to: flip(fetlock),
        radius: leg.radius.cannon,
        bone: boneIndex(names[2]),
        surface: leg.wool[2] > 0.5 ? "coat" : "leg",
        wool: leg.wool[2],
        blend: 0.03,
      },
      {
        from: flip(leg.knob.at),
        to: flip(leg.knob.at),
        radius: [leg.knob.radius, leg.knob.radius],
        bone: boneIndex(names[2]),
        surface: leg.wool[2] > 0.5 ? "coat" : "leg",
        wool: leg.wool[2],
        blend: 0.04,
      },
      {
        from: flip(fetlock),
        to: flip(toe),
        radius: [leg.radius.cannon[1] * 1.12, leg.radius.cannon[1] * 1.05],
        bone: boneIndex(names[3]),
        surface: "leg",
        blend: 0.02,
      },
    );
    plan.hooves.push({ bone: names[3], at: flip(toe), size: hoof });
  }
}

export function sheepPlan({ cap, girth, leg, head, shaggy }: Proportions): Plan {
  const lift = (leg - 1) * 0.44;
  const up = (x: number, y: number, z: number): Triple => [x, y + lift, z];
  const atlas = up(0, 1.46, 0.87);
  const onHead = headFrame(atlas, 0.52, head);
  const neck = [up(0, 0.98, 0.45), up(0, 1.14, 0.61), up(0, 1.31, 0.76)] as const;
  const mane = shaggy ? 1.14 : 1;
  const joints = new Map<BoneName, Triple>();
  const hooves: Plan["hooves"] = [];
  const ears: Ear[] = [];

  joints.set("hips", up(0, 0.88, -0.4));
  joints.set("spine", up(0, 0.9, -0.05));
  joints.set("chest", up(0, 0.9, 0.22));
  joints.set("neck1", neck[0]);
  joints.set("neck2", neck[1]);
  joints.set("neck3", neck[2]);
  joints.set("head", atlas);
  joints.set("jaw", onHead(0, -0.05, 0.07));
  joints.set("bite", onHead(0, -0.05, 0.455));
  joints.set("tail1", up(0, 1, -0.74));
  joints.set("tail2", up(0, 0.86, -0.87));

  const eyes = sides.map((side) => ({
    at: onHead(side * 0.094, 0.05, 0.172),
    radius: 0.044 * head,
    side,
  }));

  joints.set("lidL", eyes[0]!.at);
  joints.set("lidR", eyes[1]!.at);

  const coat = (
    bone: BoneName,
    from: Triple,
    to: Triple,
    radius: [number, number],
    blend = 0.16,
    wool = 1,
  ): Shape => ({ from, to, radius, bone: boneIndex(bone), surface: "coat", wool, blend });

  const wool = (value: number) => value * girth;

  const shapes: Shape[] = [
    coat("hips", up(0, 0.86, -0.46), up(0, 0.89, -0.12), [wool(0.32), wool(0.375)]),
    ...sides.map((side) =>
      coat("hips", up(side * 0.13, 0.74, -0.48), up(side * 0.12, 0.8, -0.3), [
        wool(0.22),
        wool(0.24),
      ]),
    ),
    coat("spine", up(0, 0.88, -0.1), up(0, 0.88, 0.16), [wool(0.385), wool(0.385)]),
    coat("chest", up(0, 0.88, 0.16), up(0, 0.9, 0.38), [wool(0.375), wool(0.31)]),
    coat("chest", up(0, 0.75, 0.4), up(0, 0.78, 0.44), [wool(0.25), wool(0.24)]),
    coat("neck1", neck[0], neck[1], [0.265 * mane, 0.205 * mane], 0.14),
    coat("neck2", neck[1], neck[2], [0.205 * mane, 0.165 * mane], 0.1),
    coat("neck3", neck[2], atlas, [0.165 * mane, 0.13], 0.08, 0.9),
    coat("tail1", up(0, 1, -0.74), up(0, 0.86, -0.87), [0.09, 0.085], 0.08, 0.9),
    coat("tail2", up(0, 0.86, -0.87), up(0, 0.68, -0.9), [0.085, 0.05], 0.04, 0.9),
  ];

  const face = (
    bone: BoneName,
    from: Triple,
    to: Triple,
    radius: [number, number],
    blend = 0.06,
  ): Shape => ({
    from,
    to,
    radius: [radius[0] * head, radius[1] * head],
    bone: boneIndex(bone),
    surface: "face",
    blend: blend * head,
  });

  shapes.push(
    face("head", onHead(0, 0.02, 0.04), onHead(0, 0.03, 0.14), [0.12, 0.118], 0.05),
    face("head", onHead(0, 0.018, 0.16), onHead(0, 0.002, 0.36), [0.096, 0.06]),
    face("head", onHead(0, -0.004, 0.36), onHead(0, -0.012, 0.41), [0.06, 0.05], 0.04),
    ...sides.flatMap((side) => [
      // Brow, cheek and the soft side of the muzzle
      face(
        "head",
        onHead(side * 0.062, 0.082, 0.12),
        onHead(side * 0.07, 0.07, 0.17),
        [0.042, 0.036],
      ),
      face(
        "head",
        onHead(side * 0.05, -0.04, 0.1),
        onHead(side * 0.045, -0.03, 0.2),
        [0.078, 0.062],
      ),
      face(
        "head",
        onHead(side * 0.028, -0.022, 0.4),
        onHead(side * 0.026, -0.024, 0.42),
        [0.039, 0.036],
        0.03,
      ),
    ]),
    face("jaw", onHead(0, -0.075, 0.1), onHead(0, -0.066, 0.36), [0.058, 0.036], 0.035),
    face("jaw", onHead(0, -0.064, 0.36), onHead(0, -0.06, 0.41), [0.038, 0.032], 0.02),
  );

  for (const side of sides) {
    const bone: BoneName = side === 1 ? "earL" : "earR";
    const base = onHead(side * 0.095, 0.075, 0.03);
    const middle = onHead(side * 0.21, 0.055, 0);
    const tip = onHead(side * 0.3, -0.03, 0.025);
    const along: Triple = [side * 0.2, -0.1, 0.95];
    joints.set(bone, base);
    ears.push({ side, path: [base, middle, tip], front: along, width: 0.054 * head });
  }

  if (cap)
    shapes.push(
      {
        from: onHead(0, 0.09, 0.0),
        to: onHead(0, 0.115, 0.1),
        radius: [0.118 * cap * head, 0.088 * cap * head],
        bone: boneIndex("head"),
        surface: "cap",
        wool: 1,
        blend: 0.05,
      },
      ...sides.map((side): Shape => ({
        from: onHead(side * 0.07, 0.03, -0.01),
        to: onHead(side * 0.06, 0.085, 0.05),
        radius: [0.09 * head, 0.075 * head],
        bone: boneIndex("head"),
        surface: "cap",
        wool: 0.9,
        blend: 0.04,
      })),
    );

  const high = (y: number) => y * leg;

  addLeg(
    { joints, shapes, hooves },
    "F",
    {
      points: [
        up(0.17, 0.84, 0.34),
        [0.18, high(0.62), 0.25],
        [0.165, high(0.355), 0.31],
        [0.165, 0.1, 0.31],
        [0.165, 0.06, 0.335],
      ],
      radius: { upper: [0.17, 0.105], lower: [0.088, 0.047], cannon: [0.044, 0.036] },
      wool: [0.95, 0.25, 0],
      knob: { at: [0.165, high(0.36), 0.318], radius: 0.05 },
    },
    1,
  );
  addLeg(
    { joints, shapes, hooves },
    "H",
    {
      points: [
        up(0.15, 0.86, -0.4),
        [0.185, high(0.62), -0.3],
        [0.172, high(0.37), -0.545],
        [0.172, 0.1, -0.5],
        [0.172, 0.06, -0.475],
      ],
      radius: { upper: [0.21, 0.14], lower: [0.12, 0.05], cannon: [0.046, 0.037] },
      wool: [0.95, 0.25, 0],
      knob: { at: [0.172, high(0.385), -0.562], radius: 0.043 },
    },
    1,
  );

  const far = 0.56;

  return {
    joints,
    shapes,
    eyes,
    ears,
    hooves,
    onHead,
    headSize: head,
    nostrils: sides.map((side) => onHead(side * 0.032, 0.012, 0.462)),
    mouth: [
      onHead(0.082, -0.05, 0.3),
      onHead(0.072, -0.056, 0.36),
      onHead(0.052, -0.053, 0.42),
      onHead(0.024, -0.046, 0.455),
      onHead(0, -0.043, 0.462),
      onHead(-0.024, -0.046, 0.455),
      onHead(-0.052, -0.053, 0.42),
      onHead(-0.072, -0.056, 0.36),
      onHead(-0.082, -0.05, 0.3),
    ],
    collar: { at: mid(neck[0], neck[1], 0.7), axis: [0, 0.75, 0.66] },
    grid: {
      x: [
        [-far, -0.13 * head, 0.034],
        [-0.13 * head, 0.13 * head, 0.021],
        [0.13 * head, far, 0.034],
      ],
      y: [
        [0, 0.42, 0.042],
        [0.42, atlas[1] - 0.32 * head, 0.055],
        [atlas[1] - 0.32 * head, atlas[1] + 0.3 * head, 0.021],
      ],
      z: [
        [-1.1, 0.2, 0.045],
        [0.2, atlas[2] - 0.05, 0.045],
        [atlas[2] - 0.05, atlas[2] + 0.5 * head, 0.021],
      ],
    },
    woolLength: 0.085 * (girth > 1.05 ? 1.25 : 1),
  };
}

export function alpacaPlan({ cap, girth, leg, head, shaggy }: Proportions): Plan {
  const lift = (leg - 1) * 0.7;
  const up = (x: number, y: number, z: number): Triple => [x, y + lift, z];
  const atlas = up(0, 2.2, 0.75);
  const onHead = headFrame(atlas, 0.2, head);
  const neck = [up(0, 1.3, 0.44), up(0, 1.62, 0.61), up(0, 1.93, 0.7)] as const;
  const thick = shaggy ? 1.16 : 1;
  const joints = new Map<BoneName, Triple>();
  const hooves: Plan["hooves"] = [];
  const ears: Ear[] = [];

  joints.set("hips", up(0, 1.14, -0.36));
  joints.set("spine", up(0, 1.18, -0.05));
  joints.set("chest", up(0, 1.18, 0.2));
  joints.set("neck1", neck[0]);
  joints.set("neck2", neck[1]);
  joints.set("neck3", neck[2]);
  joints.set("head", atlas);
  joints.set("jaw", onHead(0, -0.03, 0.05));
  joints.set("bite", onHead(0, -0.045, 0.335));
  joints.set("tail1", up(0, 1.27, -0.68));
  joints.set("tail2", up(0, 1.14, -0.8));

  const eyes = sides.map((side) => ({
    at: onHead(side * 0.089, 0.058, 0.128),
    radius: 0.046 * head,
    side,
  }));

  joints.set("lidL", eyes[0]!.at);
  joints.set("lidR", eyes[1]!.at);

  const coat = (
    bone: BoneName,
    from: Triple,
    to: Triple,
    radius: [number, number],
    surface: Shape["surface"] = "coat",
    blend = 0.16,
  ): Shape => ({ from, to, radius, bone: boneIndex(bone), surface, wool: 1, blend });

  const wool = (value: number) => value * girth;

  const shapes: Shape[] = [
    coat("hips", up(0, 1.12, -0.42), up(0, 1.15, -0.12), [wool(0.28), wool(0.325)]),
    ...sides.map((side) =>
      coat("hips", up(side * 0.1, 1.0, -0.42), up(side * 0.1, 1.05, -0.28), [
        wool(0.2),
        wool(0.22),
      ]),
    ),
    coat("spine", up(0, 1.15, -0.1), up(0, 1.15, 0.14), [wool(0.33), wool(0.33)]),
    coat("chest", up(0, 1.15, 0.14), up(0, 1.18, 0.33), [wool(0.325), wool(0.27)]),
    coat("chest", up(0, 1.02, 0.36), up(0, 1.06, 0.4), [wool(0.21), wool(0.2)]),
    coat("neck1", neck[0], neck[1], [0.215 * thick, 0.165 * thick], "neck", 0.16),
    coat("neck2", neck[1], neck[2], [0.165 * thick, 0.138 * thick], "neck", 0.08),
    coat("neck3", neck[2], atlas, [0.138 * thick, 0.118], "neck", 0.06),
    coat("tail1", up(0, 1.27, -0.68), up(0, 1.14, -0.8), [0.08, 0.085], "coat", 0.08),
    coat("tail2", up(0, 1.14, -0.8), up(0, 0.97, -0.83), [0.085, 0.045], "coat", 0.04),
  ];

  const skull = (
    bone: BoneName,
    from: Triple,
    to: Triple,
    radius: [number, number],
    blend = 0.05,
    surface: Shape["surface"] = "face",
    fluff = 0,
  ): Shape => ({
    from,
    to,
    radius: [radius[0] * head, radius[1] * head],
    bone: boneIndex(bone),
    surface,
    wool: fluff,
    blend: blend * head,
  });

  shapes.push(
    skull("head", onHead(0, 0.03, 0.02), onHead(0, 0.045, 0.1), [0.115, 0.108], 0.05, "neck", 0.35),
    skull("head", onHead(0, 0.03, 0.13), onHead(0, 0.0, 0.26), [0.085, 0.052]),
    ...sides.flatMap((side) => [
      skull(
        "head",
        onHead(side * 0.05, -0.02, 0.03),
        onHead(side * 0.045, -0.015, 0.09),
        [0.08, 0.066],
        0.05,
        "neck",
        0.45,
      ),
      skull(
        "head",
        onHead(side * 0.055, 0.09, 0.1),
        onHead(side * 0.06, 0.08, 0.14),
        [0.036, 0.03],
      ),
      // The split upper lip
      skull(
        "head",
        onHead(side * 0.022, -0.012, 0.27),
        onHead(side * 0.02, -0.018, 0.3),
        [0.04, 0.036],
        0.018,
      ),
    ]),
    skull("jaw", onHead(0, -0.05, 0.06), onHead(0, -0.052, 0.27), [0.055, 0.032], 0.03),
  );

  for (const side of sides) {
    const bone: BoneName = side === 1 ? "earL" : "earR";
    const base = onHead(side * 0.068, 0.12, 0);
    const middle = onHead(side * 0.1, 0.25, -0.025);
    const tip = onHead(side * 0.075, 0.37, 0.01);
    const along: Triple = [side * 0.35, 0.05, 0.93];
    joints.set(bone, base);
    ears.push({ side, path: [base, middle, tip], front: along, width: 0.048 * head });
  }

  shapes.push(
    {
      from: onHead(0, 0.13, 0.0),
      to: onHead(0, 0.15, 0.085),
      radius: [0.1 * cap * head, 0.092 * cap * head],
      bone: boneIndex("head"),
      surface: "cap",
      wool: 1.1,
      blend: 0.05,
    },
    {
      from: onHead(0, 0.12, 0.1),
      to: onHead(0, 0.1, 0.14),
      radius: [0.062 * cap * head, 0.04 * cap * head],
      bone: boneIndex("head"),
      surface: "cap",
      wool: 0.9,
      blend: 0.04,
    },
  );

  const high = (y: number) => y * leg;
  const pants = shaggy ? 1.3 : 1;

  addLeg(
    { joints, shapes, hooves },
    "F",
    {
      points: [
        up(0.15, 1.08, 0.31),
        [0.16, high(0.84), 0.22],
        [0.15, high(0.46), 0.28],
        [0.15, 0.11, 0.28],
        [0.15, 0.06, 0.305],
      ],
      radius: {
        upper: [0.16, 0.125],
        lower: [0.115 * pants, 0.068 * pants],
        cannon: [0.06 * pants, 0.043 * pants],
      },
      wool: [1, 0.9, 0.55],
      knob: { at: [0.15, high(0.46), 0.287], radius: 0.066 * pants },
    },
    0.95,
  );
  addLeg(
    { joints, shapes, hooves },
    "H",
    {
      points: [
        up(0.14, 1.12, -0.36),
        [0.17, high(0.84), -0.27],
        [0.155, high(0.47), -0.5],
        [0.155, 0.11, -0.45],
        [0.155, 0.06, -0.425],
      ],
      radius: {
        upper: [0.2, 0.155],
        lower: [0.135 * pants, 0.07 * pants],
        cannon: [0.06 * pants, 0.044 * pants],
      },
      wool: [1, 0.9, 0.55],
      knob: { at: [0.155, high(0.48), -0.515], radius: 0.058 * pants },
    },
    0.95,
  );

  return {
    joints,
    shapes,
    eyes,
    ears,
    hooves,
    onHead,
    headSize: head,
    nostrils: sides.map((side) => onHead(side * 0.02, 0.012, 0.332)),
    mouth: [
      onHead(0.062, -0.034, 0.2),
      onHead(0.058, -0.042, 0.25),
      onHead(0.045, -0.044, 0.3),
      onHead(0.022, -0.044, 0.332),
      onHead(0, -0.03, 0.338),
      onHead(-0.022, -0.044, 0.332),
      onHead(-0.045, -0.044, 0.3),
      onHead(-0.058, -0.042, 0.25),
      onHead(-0.062, -0.034, 0.2),
    ],
    collar: { at: mid(neck[0], neck[1], 0.75), axis: [0, 0.9, 0.42] },
    grid: {
      x: [
        [-0.48, -0.12 * head, 0.034],
        [-0.12 * head, 0.12 * head, 0.021],
        [0.12 * head, 0.48, 0.034],
      ],
      y: [
        [0, atlas[1] - 0.2 * head, 0.052],
        [atlas[1] - 0.2 * head, atlas[1] + 0.44 * head, 0.021],
      ],
      z: [
        [-1, atlas[2] - 0.12, 0.045],
        [atlas[2] - 0.12, atlas[2] + 0.4 * head, 0.021],
      ],
    },
    woolLength: shaggy ? 0.13 : 0.085,
  };
}
