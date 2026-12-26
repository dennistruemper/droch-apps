import { Bone, Group, Matrix4, Skeleton, SkinnedMesh, Sphere, Vector3 } from "three";
import type { BufferGeometry, Material, Object3D } from "three";
import { sewing, type Detail, type Sewing, type Triple, type Weights } from "./sewing.ts";

/** Yarn colours: stronger than the buildings, so the animals stand out on the meadow. */
const dye = {
  milk: "#fff3dc",
  snow: "#ffffff",
  honey: "#efb65c",
  peach: "#f4b48c",
  oat: "#e9c88c",
  cocoa: "#9a5a34",
  cocoaDark: "#5f3421",
  soot: "#3b3140",
  ash: "#9a98ba",
  ashLight: "#d8d6e6",
  caramel: "#d98a45",
  sand: "#f8dcae",
  rose: "#ee6f9c",
  blush: "#f58f8f",
  cherry: "#d93f45",
  sun: "#ffc83d",
  sky: "#4fa9dc",
  mint: "#4db892",
  plum: "#7a58b8",
  hoof: "#5a3d2e",
  thread: "#4a2c20",
  bead: "#17120f",
  grass: "#3f9a3d",
} as const;

type Dye = keyof typeof dye;

/** Everything the puppeteer needs to know about a toy, before its size is applied. */
export type Rig = {
  size: number;
  /** Half the distance between the feet, sideways and lengthwise. */
  stance: readonly [width: number, length: number];
  hip: number;
  ankle: number;
  middle: number;
  /** Height and forward position of the neck's sewn end and of the head's joint. */
  chest: readonly [y: number, z: number];
  raised: readonly [y: number, z: number];
  lowered: readonly [y: number, z: number];
  /** Pitch of the lowered head. */
  nod: number;
  /** From the middle to the mouth of the lowered head. */
  reach: number;
  stride: number;
  droop: number;
  detail: Detail;
};

const rigs = new WeakMap<BufferGeometry, Rig>();

/** The puppet inside a model made here. */
export function findPuppet(object: Object3D) {
  const mesh = object.children[0];
  const rig = mesh instanceof SkinnedMesh ? rigs.get(mesh.geometry) : undefined;

  if (!(mesh instanceof SkinnedMesh) || !rig) throw new Error("Not a toy");

  return { mesh, rig };
}

const legNames = ["legLF", "legRF", "legLH", "legRH"] as const;
const footNames = ["footLF", "footRF", "footLH", "footRH"] as const;

type Joint = { name: string; at: Triple; parent?: string };

const mix = (from: string, to: string, share: number): Weights => {
  const smooth = Math.min(1, Math.max(0, share));

  return [
    [from, 1 - smooth],
    [to, smooth],
  ];
};

type Frame = Omit<Rig, "lowered" | "reach" | "detail"> & {
  /** Forward position of the lowered head's joint. */
  graze: number;
  /** Relative to the head's joint. */
  mouth: readonly [y: number, z: number];
  ear: Triple;
  tail: Triple;
  /** Where the end of a scarf hangs from. */
  knot: Triple;
};

const mouthHeight = 0.15;

function skeleton(frame: Frame): Joint[] {
  const [width, length] = frame.stance;
  const { chest, raised, mouth, ear, tail } = frame;
  const head: Triple = [0, ...raised];

  const corners = [
    [width, length],
    [-width, length],
    [width, -length],
    [-width, -length],
  ] as const;

  return [
    { name: "body", at: [0, frame.middle, 0] },
    { name: "neck", at: [0, ...chest] },
    { name: "nape", at: [0, (chest[0] + raised[0]) / 2, (chest[1] + raised[1]) / 2] },
    { name: "head", at: head },
    { name: "jaw", at: [0, head[1] + mouth[0], head[2] + mouth[1] * 0.4], parent: "head" },
    { name: "straw", at: [0, head[1] + mouth[0], head[2] + mouth[1]], parent: "head" },
    { name: "earL", at: [ear[0], head[1] + ear[1], head[2] + ear[2]], parent: "head" },
    { name: "earR", at: [-ear[0], head[1] + ear[1], head[2] + ear[2]], parent: "head" },
    { name: "scarf", at: frame.knot, parent: "nape" },
    { name: "tail", at: tail, parent: "body" },
    ...corners.flatMap(([x, z], index): Joint[] => [
      { name: legNames[index]!, at: [x, frame.hip, z] },
      { name: footNames[index]!, at: [x, 0, z] },
    ]),
  ];
}

function assemble(frame: Frame, joints: Joint[], work: Sewing, material: Material) {
  const { geometry, detail } = work.finish();
  const { mouth, nod, graze } = frame;
  const drop = mouth[0] * Math.cos(nod) - mouth[1] * Math.sin(nod);
  const forward = mouth[0] * Math.sin(nod) + mouth[1] * Math.cos(nod);
  rigs.set(geometry, {
    ...frame,
    detail,
    lowered: [mouthHeight - drop, graze],
    reach: (graze + forward) * frame.size,
  });

  const mesh = new SkinnedMesh(geometry, material);

  const bones = joints.map(({ name, at, parent }) => {
    const bone = new Bone();
    bone.name = name;
    const origin = joints.find((joint) => joint.name === parent)?.at ?? [0, 0, 0];
    bone.position.set(at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]);

    return bone;
  });

  for (const [index, { parent }] of joints.entries())
    (bones.find((bone) => bone.name === parent) ?? mesh).add(bones[index]!);

  mesh.bind(
    new Skeleton(
      bones,
      joints.map(({ at }) => new Matrix4().makeTranslation(-at[0], -at[1], -at[2])),
    ),
    new Matrix4(),
  );
  // Computing this from every skinned point would take longer than drawing the animal.
  mesh.boundingSphere = new Sphere(new Vector3(0, 1.2, 0.2), 2.1);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.scale.setScalar(frame.size);

  const group = new Group();
  group.add(mesh);

  return group;
}

const line = (...points: Triple[]) => points.map((point) => new Vector3(...point));

/** Points on an ellipsoid's front, for things sewn onto it. */
const onto =
  (center: Triple, size: Triple, out = 1) =>
  (x: number, y: number): Triple => {
    const depth = Math.sqrt(Math.max(0, 1 - (x / size[0]) ** 2 - (y / size[1]) ** 2));

    return [center[0] + x, center[1] + y, center[2] + size[2] * depth * out];
  };

type Face = {
  face: Dye;
  muzzle: Dye;
  eyes?: "bead" | "button";
  cheeks?: Dye;
};

/** Eyes, muzzle, embroidered nose and mouth, and the jaw that chews. */
function face(
  work: Sewing,
  look: Face,
  joint: Triple,
  head: { center: Triple; size: Triple },
  muzzle: { center: Triple; size: Triple },
  eye: { x: number; y: number; size: number },
) {
  const add = (offset: Triple): Triple => [
    joint[0] + offset[0],
    joint[1] + offset[1],
    joint[2] + offset[2],
  ];

  const dark = look.face === "soot" || look.face === "cocoaDark";
  const thread = look.muzzle === "soot" || look.muzzle === "cocoaDark" ? dye.sand : dye.thread;
  const center = add(head.center);
  const front = add(muzzle.center);
  const skin = onto(center, head.size);
  const lip = onto(front, muzzle.size, 1.02);

  work.ball(head.size, { at: center, color: dye[look.face], hold: "head" });
  work.ball(muzzle.size, { at: front, color: dye[look.muzzle], hold: "head" });
  work.ball([muzzle.size[0] * 0.8, muzzle.size[1] * 0.55, muzzle.size[2] * 0.85], {
    at: [front[0], front[1] - muzzle.size[1] * 0.72, front[2] - muzzle.size[2] * 0.12],
    color: dye[look.muzzle],
    hold: "jaw",
  });

  for (const side of [1, -1]) {
    const [x, y, z] = skin(eye.x * side, eye.y);

    if (look.eyes === "button") {
      const turn: Triple = [-0.15, side * 0.5, 0];
      const color = dark ? dye.sun : dye.bead;
      work.ball([eye.size * 1.25, eye.size * 1.25, eye.size * 0.5], {
        at: [x, y, z],
        turn,
        color,
        stitch: "bead",
        hold: "head",
      });
      const cross = eye.size * 0.45;
      const away = z + eye.size * 0.5;

      for (const slant of [1, -1])
        work.strand({
          points: line(
            [x - cross + side * 0.012, y - cross * slant, away],
            [x + cross + side * 0.012, y + cross * slant, away],
          ),
          radius: eye.size * 0.16,
          color: dark ? dye.thread : dye.snow,
          hold: "head",
        });
    } else {
      if (dark)
        work.ball([eye.size * 1.5, eye.size * 1.55, eye.size * 0.6], {
          at: [x, y, z - eye.size * 0.1],
          turn: [-0.1, side * 0.45, 0],
          color: dye.snow,
          stitch: "felt",
          hold: "head",
        });
      work.ball([eye.size, eye.size * 1.12, eye.size * 0.8], {
        at: [x + side * 0.004, y, z + eye.size * (dark ? 0.35 : 0.1)],
        color: dye.bead,
        stitch: "bead",
        hold: "head",
        sides: 12,
      });
      // The glint also shows when the sun is behind the animal.
      work.ball([eye.size * 0.28, eye.size * 0.28, eye.size * 0.2], {
        at: [x + eye.size * 0.3, y + eye.size * 0.42, z + eye.size * (dark ? 1.02 : 0.76)],
        color: dye.snow,
        stitch: "bead",
        hold: "head",
        sides: 6,
      });
    }

    if (look.cheeks) {
      const [cheekX, cheekY, cheekZ] = skin(side * eye.x * 1.18, eye.y - eye.size * 2.4);
      work.ball([eye.size * 1.05, eye.size * 0.85, eye.size * 0.35], {
        at: [cheekX, cheekY, cheekZ],
        turn: [0.15, side * 0.8, 0],
        color: dye[look.cheeks],
        hold: "head",
      });
    }
  }

  // A satin-stitch nose: threads side by side, longest in the middle.
  const unit = muzzle.size[0] / 0.17;

  for (let index = -3; index <= 3; index++) {
    const x = index * 0.017 * unit;
    const top = 0.075 * unit;
    const bottom = top - (0.075 - Math.abs(index) * 0.017) * unit;
    work.strand({
      points: line(lip(x, top), lip(x, (top + bottom) / 2), lip(x, bottom)),
      radius: 0.012 * unit,
      color: look.muzzle === "soot" || look.muzzle === "cocoaDark" ? dye.blush : thread,
      hold: "head",
      sides: 4,
    });
  }

  const mouth = -0.035 * unit;
  work.strand({
    points: line(lip(0, 0.01 * unit), lip(0, mouth)),
    radius: 0.009 * unit,
    color: thread,
    hold: "head",
    sides: 4,
  });

  for (const side of [1, -1])
    work.strand({
      points: [0, 0.03, 0.06, 0.085].map(
        (x, index) =>
          new Vector3(...lip(x * side * unit, mouth - [0, 0.028, 0.026, 0.004][index]! * unit)),
      ),
      radius: 0.009 * unit,
      color: thread,
      hold: "head",
      sides: 4,
    });

  // The yarn grass hanging out while chewing; the puppeteer hides it otherwise.
  const [, strawY, strawZ] = lip(0, mouth);

  for (const [x, bend] of [
    [0.05, 0.13],
    [0.015, 0.03],
    [-0.04, -0.12],
  ] as const)
    work.strand({
      points: line(
        [x, strawY - 0.02, strawZ - 0.03],
        [x + bend * 0.5, strawY - 0.05, strawZ + 0.06],
        [x + bend, strawY - 0.15, strawZ + 0.07],
        [x + bend * 1.2, strawY - 0.23, strawZ + 0.04],
      ),
      radius: 0.018,
      color: dye.grass,
      hold: "straw",
    });
}

/** A stitched-on patch following an ellipsoid. */
function patch(work: Sewing, center: Triple, size: Triple, side: number, color: Dye, thread: Dye) {
  const at = (u: number, v: number, out: number): Vector3 => {
    const tilt = 0.32 + v * 0.42;
    const turn = -0.1 + u * 0.42;

    return new Vector3(
      center[0] + side * Math.cos(tilt) * Math.cos(turn) * size[0] * out,
      center[1] + Math.sin(tilt) * size[1] * out,
      center[2] + Math.cos(tilt) * Math.sin(turn) * size[2] * out,
    );
  };

  const middle = at(0, 0, 1.08);
  work.round({
    // A flat, slightly domed square with four soft corners.
    profile: (t) => [0.235 * Math.min(1, t * 1.15) ** 0.9, 0.05 * (1 - t ** 3)],
    at: [middle.x, middle.y, middle.z],
    turn: [-0.32, side * (Math.PI / 2 + 0.1), 0],
    color: dye[color],
    hold: "body",
    sides: 20,
  });

  for (let index = 0; index < 12; index++) {
    const angle = (index / 12) * Math.PI * 2;

    const reach = (away: number) => {
      const y = Math.sin(angle) * away;
      const z = Math.cos(angle) * away;

      return new Vector3(
        middle.x + side * (0.055 - y * 0.32 - (away > 0.21 ? 0.03 : 0)),
        middle.y + y,
        middle.z + z,
      );
    };

    work.strand({
      points: [reach(0.17), reach(0.215), reach(0.265)],
      radius: 0.017,
      color: dye[thread],
      hold: "body",
    });
  }
}

/** A ring of thick knitting around the neck with a hanging, fringed end. */
function scarf(work: Sewing, center: Triple, radius: number, tilt: number, colors: [Dye, Dye]) {
  const [x, y, z] = center;
  const paint = (t: number) => dye[colors[Math.floor(t * 12) % 2]!];
  work.strand({
    points: Array.from({ length: 20 }, (_, index) => {
      const angle = (index / 20) * Math.PI * 2;
      const forward = Math.cos(angle) * radius;

      return new Vector3(
        x + Math.sin(angle) * radius,
        y - forward * Math.sin(tilt),
        z + forward * Math.cos(tilt),
      );
    }),
    radius: 0.092,
    closed: true,
    stitch: "knit",
    sides: 9,
    color: paint,
    hold: "nape",
  });
  const top: Triple = [x + 0.1, y - radius * Math.sin(tilt), z + radius * Math.cos(tilt) + 0.09];
  work.ball([0.085, 0.07, 0.085], { at: top, color: dye[colors[0]], stitch: "knit", hold: "nape" });
  work.ball([0.1, 0.035, 0.2], {
    at: [top[0] + 0.02, top[1] - 0.2, top[2] + 0.02],
    turn: [Math.PI / 2, 0, 0],
    color: (t) => dye[colors[Math.floor(t * 6) % 2]!],
    stitch: "knit",
    hold: "scarf",
  });

  for (const dx of [-0.05, 0, 0.05])
    work.strand({
      points: line(
        [top[0] + 0.02 + dx, top[1] - 0.36, top[2] + 0.02],
        [top[0] + 0.02 + dx * 1.3, top[1] - 0.48, top[2] + 0.03],
      ),
      radius: 0.018,
      color: dye[colors[1]],
      hold: "scarf",
    });
}

function bow(work: Sewing, [x, y, z]: Triple, color: Dye, size: number) {
  for (const side of [1, -1]) {
    work.ball([0.075 * size, 0.045 * size, 0.1 * size], {
      at: [x + side * 0.1 * size, y + 0.02 * size, z],
      turn: [0, (side * Math.PI) / 2, 0],
      color: dye[color],
      stitch: "knit",
      hold: "head",
    });
    work.strand({
      points: line(
        [x + side * 0.02, y, z + 0.02],
        [x + side * 0.06 * size, y - 0.07 * size, z + 0.045],
        [x + side * 0.075 * size, y - 0.15 * size, z + 0.05],
      ),
      radius: 0.02 * size,
      color: dye[color],
      hold: "head",
    });
  }

  work.ball([0.042 * size, 0.05 * size, 0.05 * size], {
    at: [x, y, z + 0.015],
    color: dye[color],
    hold: "head",
  });
}

function daisy(work: Sewing, [x, y, z]: Triple) {
  for (let index = 0; index < 7; index++) {
    const angle = (index / 7) * Math.PI * 2;
    work.ball([0.045, 0.045, 0.025], {
      at: [x + Math.cos(angle) * 0.07, y + Math.sin(angle) * 0.07, z],
      color: dye.snow,
      stitch: "felt",
      hold: "head",
      sides: 8,
    });
  }

  work.ball([0.045, 0.045, 0.045], { at: [x, y, z + 0.01], color: dye.sun, hold: "head" });
}

/** Threads bound together at the top. */
function tassel(work: Sewing, [x, y, z]: Triple, color: Dye, band: Dye) {
  work.ball([0.075, 0.075, 0.08], { at: [x, y, z - 0.04], color: dye[color], hold: "tail" });
  work.strand({
    points: Array.from({ length: 10 }, (_, index) => {
      const angle = (index / 10) * Math.PI * 2;

      return new Vector3(x + Math.cos(angle) * 0.055, y - 0.06, z - 0.06 + Math.sin(angle) * 0.055);
    }),
    radius: 0.022,
    closed: true,
    color: dye[band],
    hold: "tail",
  });

  for (let index = 0; index < 9; index++) {
    const angle = (index / 8) * Math.PI * 2;
    const out = index === 8 ? 0 : 1;
    const dx = Math.cos(angle) * out;
    const dz = Math.sin(angle) * out;
    work.strand({
      points: line(
        [x + dx * 0.035, y - 0.05, z - 0.06 + dz * 0.035],
        [x + dx * 0.075, y - 0.17, z - 0.08 + dz * 0.07],
        [x + dx * 0.085, y - 0.31, z - 0.07 + dz * 0.075],
      ),
      radius: 0.026,
      color: dye[color],
      hold: "tail",
    });
  }
}

/** Four stuffed tubes with crocheted feet, sewn on at the hip. */
function legs(
  work: Sewing,
  frame: Frame,
  radius: number,
  color: (t: number) => string,
  foot: Dye,
  stitch: "crochet" | "knit",
) {
  const [width, length] = frame.stance;

  for (const [index, [x, z]] of (
    [
      [width, length],
      [-width, length],
      [width, -length],
      [-width, -length],
    ] as const
  ).entries()) {
    const { ankle, hip } = frame;
    const [leg, toe] = [legNames[index]!, footNames[index]!];
    work.round({
      at: [x, hip + 0.06, z],
      turn: [Math.PI / 2, 0, 0],
      profile: (t) => [
        radius * Math.min(1, Math.sin(Math.min(1, t * 5) * Math.PI * 0.5)) * (1.18 - t * 0.28),
        t * (hip + 0.06 - ankle * 0.6),
      ],
      color,
      stitch,
      hold: (_x, y) => mix(toe, leg, (y - ankle * 0.8) / 0.12),
    });
    work.ball([radius * 1.22, radius * 1.42, ankle], {
      at: [x, ankle, z + radius * 0.2],
      turn: [Math.PI / 2, 0, 0],
      color: dye[foot],
      hold: toe,
    });
  }
}

export type SheepLook = Face & {
  wool: Dye;
  curls?: Dye;
  legs: Dye;
  foot: Dye;
  size?: number;
  head?: number;
  fluff?: number;
  horns?: boolean;
  goat?: boolean;
  scarf?: [Dye, Dye];
  patch?: Dye;
  bow?: Dye;
  daisy?: boolean;
  tassel?: Dye;
};

export function sheep(look: SheepLook, material: Material) {
  const { size = 1, fluff = 1, head: big = 1, wool } = look;

  const frame: Frame = {
    size,
    stance: [0.27, 0.36],
    hip: 0.6,
    ankle: 0.1,
    middle: 0.6,
    chest: [1.0, 0.42],
    raised: [1.2, 0.72 + (fluff - 1) * 0.6],
    graze: 0.98 + (fluff - 1) * 0.6,
    nod: 0.95,
    mouth: [-0.13 * big, 0.5 * big],
    ear: [0.24 * big, 0.12 * big, 0.06],
    tail: [0, 1.02, -0.78 * fluff],
    knot: [0.1, 0.78, 0.92 + (fluff - 1) * 0.5],
    stride: 0.78 * size,
    droop: 0.42,
  };

  const joints = skeleton(frame);

  const work = sewing(
    joints.map(({ name }) => name),
    0.082 / Math.sqrt(size),
  );

  const joint: Triple = [0, ...frame.raised];
  const center: Triple = [0, 0.93, -0.02];
  const trunk: Triple = [0.56 * fluff, 0.5 * fluff, 0.74 * fluff];
  const curl = { loop: 0.08, yarn: 0.033, spacing: 0.121 };

  const stripes = look.bow;
  legs(
    work,
    frame,
    0.125,
    stripes ? (t) => (Math.floor(t * 8) % 2 ? dye[stripes] : dye[look.legs]) : () => dye[look.legs],
    look.foot,
    "crochet",
  );

  work.ball(trunk, { at: center, color: dye[wool], stitch: "boucle", hold: "body" });
  const bare = new Vector3(look.patch ? 1 : 9, 0.35, -0.12).normalize();
  work.fleece({
    ...curl,
    at: center,
    size: trunk,
    color: dye[wool],
    hold: "body",
    keep: (normal) => normal.distanceTo(bare) > 0.47 || !look.patch,
  });

  if (look.patch) patch(work, center, [trunk[0] * 1.05, trunk[1], trunk[2]], 1, look.patch, "snow");

  // The neck reaches from inside the fleece into the head.
  const neckHold = (_x: number, y: number, z: number): Weights => {
    const along = (z - frame.chest[1]) / (frame.raised[1] - frame.chest[1]) + (y - 1.1) * 0.2;

    return along < 0.55
      ? mix("neck", "nape", along / 0.55)
      : mix("nape", "head", (along - 0.55) / 0.6);
  };

  const throat: Triple = [0, 1.08, 0.56 + (fluff - 1) * 0.4];
  const collar: Triple = [0.27, 0.27, 0.26];
  work.ball(collar, { at: throat, color: dye[wool], stitch: "boucle", hold: neckHold });
  work.fleece({
    ...curl,
    at: throat,
    size: collar,
    color: dye[wool],
    hold: neckHold,
    keep: (normal) => normal.z > -0.5 && normal.z < 0.8,
  });

  const skull: Triple = [0.27 * big, 0.285 * big, 0.32 * big];
  const skullAt: Triple = [0, 0.05 * big, 0.13 * big];
  face(
    work,
    look,
    joint,
    { center: skullAt, size: skull },
    { center: [0, -0.055 * big, 0.36 * big], size: [0.165 * big, 0.135 * big, 0.15 * big] },
    { x: 0.135 * big, y: 0.075 * big, size: 0.05 * big },
  );
  const crown: Triple = [0, joint[1] + skullAt[1] + 0.01, joint[2] + skullAt[2] - 0.01];

  if (look.curls)
    work.fleece({
      at: crown,
      size: skull,
      loop: 0.066,
      yarn: 0.031,
      spacing: 0.1,
      color: dye[look.curls],
      hold: "head",
      keep: (normal) => normal.y > 0.42 && normal.z < 0.3,
    });

  // The back of the head disappears in wool.
  work.fleece({
    ...curl,
    at: crown,
    size: skull,
    color: dye[wool],
    hold: "head",
    keep: (normal) => normal.z < -0.3 && (!look.curls || normal.y < 0.42),
  });

  for (const side of [1, -1]) {
    const hold = side > 0 ? "earL" : "earR";
    const [x, y, z] = [frame.ear[0] * side, joint[1] + frame.ear[1], joint[2] + frame.ear[2]];
    work.ball([0.085 * big, 0.045 * big, 0.16 * big], {
      at: [x + side * 0.13 * big, y, z],
      turn: [0.5, (side * Math.PI) / 2, 0],
      color: dye[look.face],
      hold,
    });
    work.ball([0.05 * big, 0.03 * big, 0.11 * big], {
      at: [x + side * 0.135 * big, y - 0.012, z + 0.03 * big],
      turn: [0.9, (side * Math.PI) / 2, 0],
      color: dye.blush,
      stitch: "felt",
      hold,
    });

    if (look.horns)
      work.strand({
        points: Array.from({ length: 26 }, (_, index) => {
          const t = index / 25;
          // From the forehead back, down and forward again around the ear.
          const angle = -0.35 + t * 7.4;
          const radius = 0.27 * (1 - t * 0.62);

          return new Vector3(
            side * (0.13 + Math.sqrt(t) * 0.3),
            joint[1] + 0.1 + Math.cos(angle) * radius,
            joint[2] + 0.04 - Math.sin(angle) * radius,
          );
        }),
        radius: (t) => 0.095 * (1 - t * 0.68),
        sides: 9,
        stitch: "crochet",
        color: (t) => (Math.floor(t * 12.9) % 2 ? dye.cocoa : dye.sand),
        hold: "head",
      });
  }

  if (look.goat) {
    for (const side of [1, -1])
      work.strand({
        points: Array.from({ length: 12 }, (_, index) => {
          const t = index / 11;

          return new Vector3(
            side * (0.09 + t * 0.14) * big,
            joint[1] + (0.27 + Math.sin(t * 1.8) * 0.36) * big,
            joint[2] + (0.12 - t * t * 0.36) * big,
          );
        }),
        radius: (t) => 0.06 * (1 - t * 0.7) * big,
        sides: 9,
        stitch: "crochet",
        color: (t) => (Math.floor(t * 8.9) % 2 ? dye.caramel : dye.sand),
        hold: "head",
      });

    // A beard of loose threads.
    for (const x of [-0.045, 0, 0.045])
      work.strand({
        points: line(
          [x * big, joint[1] - 0.15 * big, joint[2] + 0.4 * big],
          [x * 0.8 * big, joint[1] - 0.27 * big, joint[2] + 0.4 * big],
          [x * 0.3 * big, joint[1] - 0.38 * big, joint[2] + 0.38 * big],
        ),
        radius: 0.028 * big,
        color: dye[wool],
        hold: "jaw",
      });
  }

  if (look.tassel) tassel(work, frame.tail, look.tassel, "cherry");
  else {
    work.fleece({
      at: [0, frame.tail[1] - 0.02, frame.tail[2] - 0.05],
      size: [0.12, 0.13, 0.13],
      loop: 0.08,
      yarn: 0.036,
      spacing: 0.115,
      color: dye[wool],
      hold: "tail",
    });
    work.ball([0.12, 0.13, 0.13], {
      at: [0, frame.tail[1] - 0.02, frame.tail[2] - 0.05],
      color: dye[wool],
      stitch: "boucle",
      hold: "tail",
    });
  }

  if (look.scarf) scarf(work, [0, 1.04, 0.62 + (fluff - 1) * 0.5], 0.345, 0.9, look.scarf);

  if (look.bow)
    bow(work, [0.2 * big, joint[1] + 0.33 * big, joint[2] + 0.2 * big], look.bow, 1.25 * big);

  if (look.daisy) daisy(work, [0.17, joint[1] + 0.33, joint[2] + 0.22]);

  return assemble(frame, joints, work, material);
}

export type AlpacaLook = Face & {
  coat: Dye;
  neck?: Dye;
  tuft: Dye;
  foot: Dye;
  mop?: number;
  size?: number;
  scarf?: [Dye, Dye];
  blanket?: [Dye, Dye, Dye];
  shaggy?: boolean;
};

export function alpaca(look: AlpacaLook, material: Material) {
  const { coat, neck = coat, tuft, mop = 1, size = 1 } = look;

  const frame: Frame = {
    size,
    stance: [0.24, 0.4],
    hip: 0.98,
    ankle: 0.1,
    middle: 1,
    chest: [1.28, 0.5],
    raised: [2.16, 0.72],
    graze: 1.2,
    nod: 0.95,
    mouth: [-0.06, 0.47],
    ear: [0.15, 0.2, 0.0],
    tail: [0, 1.3, -0.72],
    knot: [0.1, 1.52, 0.9],
    stride: 1.05 * size,
    droop: 0.18,
  };

  const joints = skeleton(frame);

  const work = sewing(
    joints.map(({ name }) => name),
    0.086 / Math.sqrt(size),
  );

  const joint: Triple = [0, ...frame.raised];
  const curl = { loop: 0.08, yarn: 0.033, spacing: 0.121 };

  legs(work, frame, 0.135, () => dye[coat], look.foot, "knit");

  const girth = (z: number) => 0.46 * (1 - Math.abs((z + 0.02) / 0.76) ** 2.6) ** 0.5;
  const middle: Triple = [0, 1.13, -0.02];
  work.round({
    at: middle,
    profile: (t) => {
      const along = -0.76 * Math.cos(Math.PI * t);

      return [girth(Math.max(-0.78, Math.min(0.74, along - 0.02))), along];
    },
    color: dye[coat],
    stitch: "knit",
    hold: "body",
    sides: 22,
  });

  if (look.shaggy)
    work.fleece({
      ...curl,
      loop: 0.095,
      at: [0, 1.11, -0.02],
      size: [0.46, 0.46, 0.7],
      color: dye[coat],
      hold: "body",
    });

  const neckHold = (_x: number, y: number): Weights => {
    const along = (y - 1.28) / (2.16 - 1.28);

    return along < 0.6
      ? mix("neck", "nape", (along - 0.1) / 0.5)
      : mix("nape", "head", (along - 0.62) / 0.4);
  };

  const lean = Math.atan2(frame.raised[1] - frame.chest[1], frame.raised[0] - frame.chest[0]);
  work.round({
    at: [0, frame.chest[0] - 0.1, frame.chest[1] - 0.02],
    turn: [-Math.PI / 2 + lean, 0, 0],
    profile: (t) => [(0.235 - 0.075 * t ** 0.8) * Math.min(1, 4 * (1 - t) + 0.4), t * 1.06],
    color: dye[neck],
    stitch: "knit",
    hold: neckHold,
  });

  // A curly bib hides where the neck is sewn on.
  const bib: Triple = [0.26, 0.27, 0.25];
  work.ball(bib, { at: [0, 1.3, 0.5], color: dye[neck], stitch: "boucle", hold: "neck" });
  work.fleece({
    ...curl,
    at: [0, 1.3, 0.5],
    size: bib,
    color: dye[neck],
    hold: "neck",
    keep: (normal) => normal.z > -0.55,
  });

  if (look.shaggy)
    work.fleece({
      ...curl,
      at: [0, 1.72, 0.61],
      size: [0.18, 0.42, 0.18],
      color: dye[neck],
      hold: neckHold,
      keep: (normal) => Math.abs(normal.y) < 0.85,
    });

  const skull: Triple = [0.205, 0.21, 0.25];
  const skullAt: Triple = [0, 0.09, 0.09];
  face(
    work,
    look,
    joint,
    { center: skullAt, size: skull },
    { center: [0, 0.01, 0.32], size: [0.135, 0.12, 0.16] },
    { x: 0.13, y: 0.055, size: 0.045 },
  );

  // The topknot falls over the forehead.
  const puff: Triple = [0.17 * mop, 0.13 * mop, 0.17 * mop];
  const puffAt: Triple = [0, joint[1] + 0.24 + mop * 0.05, joint[2] + 0.07 + mop * 0.03];
  work.ball(puff, { at: puffAt, color: dye[tuft], stitch: "boucle", hold: "head" });
  work.fleece({
    at: puffAt,
    size: puff,
    loop: 0.075 * Math.sqrt(mop),
    yarn: 0.034,
    spacing: 0.115,
    color: dye[tuft],
    hold: "head",
    keep: (normal) => normal.y > -0.5,
  });

  for (const side of [1, -1]) {
    const hold = side > 0 ? "earL" : "earR";
    const [x, y, z] = [frame.ear[0] * side, joint[1] + frame.ear[1], joint[2] + frame.ear[2]];
    // Curved like a banana, with the tip towards the middle.
    work.strand({
      points: Array.from({ length: 8 }, (_, index) => {
        const t = index / 7;

        return new Vector3(x + side * Math.sin(t * Math.PI) * 0.045, y - 0.04 + t * 0.48, z);
      }),
      radius: (t) => 0.032 + 0.055 * Math.sin(Math.min(1, t * 1.05 + 0.12) * Math.PI) ** 0.8,
      sides: 9,
      stitch: "crochet",
      color: dye[neck],
      hold,
    });
    work.ball([0.042, 0.025, 0.15], {
      at: [x + side * 0.04, y + 0.2, z + 0.07],
      turn: [Math.PI / 2, 0, 0],
      color: dye.blush,
      stitch: "felt",
      hold,
    });
  }

  work.ball([0.13, 0.14, 0.14], {
    at: [0, 1.27, -0.79],
    color: dye[tuft],
    stitch: "boucle",
    hold: "tail",
  });
  work.fleece({
    at: [0, 1.27, -0.79],
    size: [0.13, 0.14, 0.14],
    loop: 0.085,
    yarn: 0.036,
    spacing: 0.12,
    color: dye[tuft],
    hold: "tail",
  });

  if (look.scarf) scarf(work, [0, 1.6, 0.59], 0.235, 0.35, look.scarf);

  if (look.blanket) {
    const [first, second, trim] = look.blanket;
    const [front, back] = [0.24, -0.5];

    const cover = (z: number, angle: number, out: number) =>
      new Vector3(
        Math.cos(angle) * (girth(z) + out),
        middle[1] + Math.sin(angle) * (girth(z) + out),
        middle[2] + z,
      );

    const [from, to] = [-0.22, Math.PI + 0.22];
    work.round({
      at: middle,
      arc: [from, to],
      sides: 20,
      profile: (t) => {
        const z = back + (front - back) * t;

        return [girth(z) + 0.045, z];
      },
      color: (t) => dye[[first, second, first, trim][Math.floor(t * 7.99) % 4]!],
      hold: "body",
    });

    for (const z of [front, back])
      work.strand({
        points: Array.from({ length: 18 }, (_, index) =>
          cover(z, from + ((to - from) * index) / 17, 0.035),
        ),
        radius: 0.034,
        color: dye[trim],
        hold: "body",
      });

    for (const angle of [from, to]) {
      work.strand({
        points: Array.from({ length: 8 }, (_, index) =>
          cover(back + ((front - back) * index) / 7, angle, 0.04),
        ),
        radius: 0.032,
        color: dye[trim],
        hold: "body",
      });

      for (let index = 0; index < 8; index++) {
        const top = cover(back + ((front - back) * (index + 0.5)) / 8, angle, 0.045);
        work.strand({
          points: [
            top,
            top.clone().add(new Vector3(0, -0.07, 0)),
            top.clone().add(new Vector3(Math.sign(top.x) * -0.01, -0.15, 0)),
          ],
          radius: 0.021,
          color: dye[index % 2 ? first : second],
          hold: "body",
        });
      }
    }
  }

  return assemble(frame, joints, work, material);
}

export const flock: SheepLook[] = [
  {
    wool: "milk",
    curls: "honey",
    face: "peach",
    muzzle: "sand",
    cheeks: "blush",
    legs: "peach",
    foot: "hoof",
  },
  { wool: "snow", face: "soot", muzzle: "soot", legs: "soot", foot: "hoof", tassel: "milk" },
  {
    wool: "oat",
    face: "peach",
    muzzle: "sand",
    legs: "cocoa",
    foot: "cocoaDark",
    horns: true,
    size: 1.14,
    tassel: "honey",
  },
  {
    wool: "cocoa",
    curls: "cocoaDark",
    face: "cocoaDark",
    muzzle: "caramel",
    eyes: "button",
    legs: "cocoaDark",
    foot: "caramel",
    patch: "sky",
  },
  {
    wool: "snow",
    curls: "snow",
    face: "peach",
    muzzle: "sand",
    cheeks: "blush",
    legs: "snow",
    foot: "rose",
    size: 0.62,
    head: 1.24,
    bow: "rose",
  },
  {
    wool: "milk",
    curls: "milk",
    face: "soot",
    muzzle: "ash",
    legs: "soot",
    foot: "ash",
    daisy: true,
    patch: "sun",
  },
  {
    wool: "ash",
    curls: "ashLight",
    face: "sand",
    muzzle: "snow",
    cheeks: "blush",
    legs: "soot",
    foot: "hoof",
    fluff: 1.15,
    scarf: ["cherry", "milk"],
  },
];

export const pack: AlpacaLook[] = [
  {
    coat: "caramel",
    face: "caramel",
    muzzle: "sand",
    tuft: "sand",
    foot: "hoof",
    scarf: ["rose", "milk"],
  },
  {
    coat: "snow",
    face: "snow",
    muzzle: "sand",
    cheeks: "blush",
    tuft: "snow",
    foot: "honey",
    mop: 1.4,
    shaggy: true,
  },
  {
    coat: "cocoaDark",
    face: "cocoaDark",
    muzzle: "caramel",
    eyes: "button",
    tuft: "cocoa",
    foot: "caramel",
    mop: 1.25,
  },
  {
    coat: "cocoa",
    neck: "milk",
    face: "milk",
    muzzle: "sand",
    cheeks: "blush",
    tuft: "cocoa",
    foot: "cocoaDark",
    blanket: ["cherry", "sun", "mint"],
  },
  {
    coat: "ash",
    face: "ash",
    muzzle: "ashLight",
    tuft: "ashLight",
    foot: "soot",
    mop: 1.3,
    scarf: ["sun", "plum"],
  },
  {
    coat: "oat",
    face: "oat",
    muzzle: "snow",
    cheeks: "blush",
    tuft: "snow",
    foot: "mint",
    mop: 1.2,
    size: 0.6,
  },
];

const goats: SheepLook[] = [
  {
    wool: "snow",
    face: "milk",
    muzzle: "sand",
    cheeks: "blush",
    legs: "milk",
    foot: "hoof",
    fluff: 0.86,
  },
  {
    wool: "ashLight",
    face: "ash",
    muzzle: "snow",
    legs: "ash",
    foot: "soot",
    fluff: 0.88,
    scarf: ["mint", "milk"],
  },
  {
    wool: "cocoa",
    face: "cocoaDark",
    muzzle: "sand",
    eyes: "button",
    legs: "cocoaDark",
    foot: "hoof",
    fluff: 0.86,
    size: 1.05,
  },
  {
    wool: "honey",
    face: "sand",
    muzzle: "snow",
    cheeks: "blush",
    legs: "sand",
    foot: "cocoa",
    fluff: 0.86,
    size: 0.68,
    head: 1.15,
  },
];

export const trip = goats.map((look) => ({ ...look, goat: true }));
