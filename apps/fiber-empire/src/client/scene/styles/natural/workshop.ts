import {
  Bone,
  Color,
  Group,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  alpacaPlan,
  boneIndex,
  boneNames,
  boneParents,
  eyeDirection,
  sheepPlan,
  type Plan,
  type Proportions,
} from "./anatomy.ts";
import type { Breed } from "./breeds.ts";
import { bodyMaterial, curlTexture, fleeceMaterial } from "./fleece.ts";
import { rabbitLayers, rabbits } from "./rabbits.ts";
import { add, createMesher, cross, unit, rigid } from "./mesh.ts";
import { createBody, type Body, type Skin, type Surface, type Triple } from "./sculpt.ts";

export { flock, herd, trip, type Breed } from "./breeds.ts";

export { boneNames, boneParents, eyeDirection, type BoneName, type LegId } from "./anatomy.ts";

const tones = new Map<string, Color>();

function tone(hex: string) {
  const known = tones.get(hex) ?? new Color(hex);
  tones.set(hex, known);

  return known;
}

const smooth = (low: number, high: number, value: number) => {
  const share = Math.max(0, Math.min(1, (value - low) / (high - low)));

  return share * share * (3 - 2 * share);
};

const gap = (a: Triple, b: Triple) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Rounded clumps of fleece, about a hand wide. */
function clumps(x: number, y: number, z: number) {
  const scale = 6.2;
  let nearest = 1;

  for (let corner = 0; corner < 8; corner++) {
    const cx = Math.floor(x * scale - 0.5) + (corner & 1);
    const cy = Math.floor(y * scale - 0.5) + ((corner >> 1) & 1);
    const cz = Math.floor(z * scale - 0.5) + (corner >> 2);
    const chance = Math.sin(cx * 127.1 + cy * 311.7 + cz * 74.7) * 43758.5453;
    const spread = chance - Math.floor(chance);
    const dx = x * scale - cx - 0.25 - spread * 0.5;
    const dy = y * scale - cy - 0.25 - ((spread * 7) % 1) * 0.5;
    const dz = z * scale - cz - 0.25 - ((spread * 13) % 1) * 0.5;
    nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
  }

  return 1 - nearest;
}

type Mesher = ReturnType<typeof createMesher>;

function addSkin(mesher: Mesher, skin: Skin, plan: Plan, { coat }: Breed) {
  const paints: Record<Surface, Color> = {
    coat: tone(coat.wool),
    neck: tone(coat.neck ?? coat.wool),
    cap: tone(coat.cap ?? coat.wool),
    face: tone(coat.face),
    leg: tone(coat.legs),
    ear: tone(coat.ears ?? coat.face),
  };

  const muzzle = tone(coat.muzzle ?? coat.face);
  const pink = tone("#d98d84");
  const lash = tone("#2a1f1a");
  const dust = tone("#a98a62");
  const lips = plan.joints.get("bite")!;
  const size = plan.headSize;
  const pale = Math.min(1, paints.ear.r * 1.6);

  for (const [vertex, sample] of skin.samples.entries()) {
    let at: Triple = [
      skin.positions[vertex * 3]!,
      skin.positions[vertex * 3 + 1]!,
      skin.positions[vertex * 3 + 2]!,
    ];

    let normal: Triple = [
      skin.normals[vertex * 3]!,
      skin.normals[vertex * 3 + 1]!,
      skin.normals[vertex * 3 + 2]!,
    ];

    const { surfaces } = sample;
    const wool = smooth(0.25, 0.85, sample.wool) * Math.min(1.1, sample.wool);
    const color = new Color(0, 0, 0);
    let light = 0.42 + 0.58 * skin.open[vertex]!;

    for (const [surface, paint] of Object.entries(paints)) {
      // SAFETY: `paints` is a full record, so its keys are exactly the surfaces.
      const share = surfaces[surface as Surface];
      color.r += paint.r * share;
      color.g += paint.g * share;
      color.b += paint.b * share;
    }

    if (surfaces.face > 0.05)
      color.lerp(muzzle, surfaces.face * smooth(0.21 * size, 0.07 * size, gap(at, lips)));

    if (surfaces.ear > 0.3)
      color.lerp(pink, 0.5 * pale * surfaces.ear * smooth(0.45, 0.95, normal[2] + normal[1] * 0.2));

    for (const eye of plan.eyes)
      color.lerp(lash, 0.75 * smooth(eye.radius * 1.55, eye.radius * 1.1, gap(at, eye.at)));

    if (surfaces.leg > 0.3) light *= 0.82 + 0.18 * smooth(0.05, 0.4, at[1]);

    if (wool > 0.2) {
      const [x, y, z] = at;
      const height = clumps(x, y, z);
      const e = 0.01;
      const steep = 0.045 * wool;

      const rise: Triple = [
        ((clumps(x + e, y, z) - height) / e) * steep,
        ((clumps(x, y + e, z) - height) / e) * steep,
        ((clumps(x, y, z + e) - height) / e) * steep,
      ];

      at = add(at, normal, (height - 0.6) * steep);
      const along = rise[0] * normal[0] + rise[1] * normal[1] + rise[2] * normal[2];
      normal = unit(add(add(normal, rise, -0.8), normal, 0.8 * along));
      light *= 0.8 + 0.22 * height;
      color.lerp(dust, 0.3 * smooth(-0.1, -0.9, normal[1]) * Math.min(1, wool));
    }

    mesher.vertex({
      at,
      normal,
      color: color.multiplyScalar(light),
      bound: sample,
      gloss: 0,
      wool: wool * plan.woolLength,
    });
  }

  for (const corner of skin.index) mesher.index.push(corner);
}

function addFace(mesher: Mesher, body: Body, plan: Plan, { coat }: Breed, fine: boolean) {
  const head = rigid(boneIndex("head"));
  const ball = tone("#1a100c");
  const iris = tone(tone(coat.face).r < 0.2 ? "#8a5626" : "#5a3519");
  const shine = tone("#ffffff");

  const line = tone(coat.muzzle ?? coat.face)
    .clone()
    .multiplyScalar(0.32);

  for (const { at, radius, side } of plan.eyes) {
    const out = unit(eyeDirection(side));
    const round = { along: radius, u: radius, v: radius };
    const rows = fine ? 8 : 4;

    mesher.dome(at, out, round, Math.PI * 0.62, rows, fine ? 14 : 7, (share) => ({
      color: share > 0.46 && share < 0.72 ? iris : ball,
      bound: head,
      gloss: 1,
    }));

    const glint = unit(add(out, [side * 0.05, 0.42, 0.28]));

    mesher.dome(
      add(at, glint, radius * 0.9),
      glint,
      { along: radius * 0.16, u: radius * 0.24, v: radius * 0.24 },
      Math.PI / 2,
      2,
      fine ? 12 : 5,
      () => ({ color: shine, bound: head, gloss: 1 }),
    );

    // The lid rests over the top of the eye and turns down to blink.
    const lid = rigid(boneIndex(side === 1 ? "lidL" : "lidR"));
    const skinTone = tone(coat.face).clone().multiplyScalar(0.72);
    const cover = { along: radius * 1.08, u: radius * 1.08, v: radius * 1.08 };
    const up = unit(add(cross(cross(out, [0, 1, 0]), out), out, -0.3));

    mesher.dome(at, up, cover, Math.PI * 0.4, fine ? 5 : 3, fine ? 14 : 7, () => ({
      color: skinTone,
      bound: lid,
    }));
  }

  for (const place of plan.nostrils) {
    const at = body.snap(place, -0.004);
    const slope = body.gradient(...at);
    const out: Triple = [slope.x, slope.y, slope.z];
    const size = plan.headSize;
    mesher.dome(
      at,
      out,
      { along: 0.008 * size, u: 0.0095 * size, v: 0.016 * size },
      Math.PI / 2,
      2,
      fine ? 12 : 6,
      () => ({ color: line, bound: head }),
    );
  }

  addEars(mesher, plan, coat, fine);

  if (fine)
    mesher.tube(
      plan.mouth.map((place) => body.snap(place, -0.001)),
      (share) => 0.0055 * plan.headSize * Math.sin(Math.PI * (0.06 + share * 0.88)),
      5,
      (_, at) => ({ color: line, bound: body.sample(...at) }),
    );
}

/** Leaves with a hollow front, rooted in the hair of the head. */
function addEars(mesher: Mesher, plan: Plan, coat: Breed["coat"], fine: boolean) {
  const back = tone(coat.ears ?? coat.face);
  const inside = back.clone().lerp(tone("#d98d84"), Math.min(0.55, back.r * 0.8));
  const rows = fine ? 12 : 6;
  const around = fine ? 14 : 8;

  for (const { side, path, front, width } of plan.ears) {
    const [base, middle, tip] = path;
    const bound = rigid(boneIndex(side === 1 ? "earL" : "earR"));

    mesher.sheet(rows + 1, around, true, (r, c) => {
      const share = r / rows;
      const angle = (c / around) * Math.PI * 2;
      const rest = 1 - share;

      const curve = (axis: 0 | 1 | 2) =>
        rest * rest * base[axis] +
        2 * share * rest * (2 * middle[axis] - (base[axis] + tip[axis]) / 2) +
        share * share * tip[axis];

      const along = unit(add(tip, base, -1));
      const across = unit(cross(along, front));
      const open = cross(across, along);
      const wide = width * (0.36 + 0.7 * Math.sin(Math.PI * share ** 0.8)) * (1 - share ** 4);
      const facing = Math.sin(angle);
      const hollow = facing > 0 ? -0.25 * facing : 0.42 * facing;
      const rim = Math.cos(angle) ** 2 * 0.22;

      return {
        at: add(
          add([curve(0), curve(1), curve(2)], across, Math.cos(angle) * wide),
          open,
          (hollow + rim) * wide,
        ),
        color: facing > 0.25 ? inside : back,
        bound,
      };
    });
  }
}

function addHooves(mesher: Mesher, plan: Plan, { coat }: Breed, fine: boolean) {
  const horn = tone(coat.hooves ?? "#3a2e29");
  const foot = rigid(0);

  for (const { bone, at, size } of plan.hooves)
    for (const side of [1, -1]) {
      const bound = { ...foot, bones: [boneIndex(bone), 0, 0, 0] as const };
      const x = at[0] + side * 0.024 * size;

      // Two claws: narrow at the top, flat on the ground and pointed forward
      mesher.sheet(5, fine ? 10 : 6, true, (r, c) => {
        const angle = (c / (fine ? 10 : 6)) * Math.PI * 2;
        const share = [0.6, 0.78, 1, 1, 0.01][r]!;
        const front = Math.max(0, Math.sin(angle));

        return {
          at: [
            x + Math.cos(angle) * 0.026 * size * share * (1 - front * 0.25),
            [0.085, 0.07, 0.012, 0, 0][r]! * size,
            at[2] + 0.004 + Math.sin(angle) * (0.04 + front * 0.014) * size * share,
          ],
          color: horn,
          bound,
          gloss: 0.45,
        };
      });
    }
}

/** Blades of grass between the lips; the puppet shows them while the animal chews. */
function addBite(mesher: Mesher, plan: Plan) {
  const at = plan.joints.get("bite")!;
  const size = plan.headSize;

  for (const [lean, length, lift] of [
    [-0.9, 0.13, -0.3],
    [0.75, 0.15, -0.15],
    [1.2, 0.1, -0.5],
  ] as const) {
    const out = unit([lean, lift, 0.6]);

    const path = [-0.02, length * 0.4, length].map((far, index) =>
      add(add(at, out, far * size), [0, -1, 0], index === 2 ? 0.035 * size : 0),
    );

    mesher.tube(
      path,
      (share) => 0.0065 * size * (1.1 - share),
      3,
      () => ({ color: tone("#5f9a3f"), bound: rigid(boneIndex("bite")) }),
    );
  }
}

function addHorns(mesher: Mesher, plan: Plan, fine: boolean) {
  const steps = fine ? 40 : 14;
  const root = tone("#8f7757");
  const tip = tone("#dccba8");

  for (const side of [1, -1]) {
    const path = Array.from({ length: steps + 1 }, (_, index) => {
      const turn = (index / steps) * Math.PI * 1.72 - 0.15;
      const wide = 0.165 - 0.045 * (index / steps);

      return plan.onHead(
        side * (0.075 + 0.036 * turn + 0.008 * turn * turn),
        -0.015 + Math.cos(turn) * wide,
        -0.035 - Math.sin(turn) * wide,
      );
    });

    mesher.tube(
      path,
      (share) => {
        const ridge = fine ? 1 + 0.07 * Math.sin(share * 100) : 1;

        return (0.056 * (1 - share) ** 0.75 + 0.006) * ridge * plan.headSize;
      },
      fine ? 12 : 6,
      (share) => ({
        color: root
          .clone()
          .lerp(tip, share)
          .multiplyScalar(fine ? 0.86 + 0.14 * Math.sin(share * 100) : 0.9),
        bound: rigid(boneIndex("head")),
        gloss: 0.3,
      }),
    );
  }
}

/** Two horns that rise and bend back, and a beard that moves with the jaw. */
function addGoat(mesher: Mesher, plan: Plan, { coat }: Breed, fine: boolean) {
  const steps = fine ? 24 : 10;
  const root = tone("#6f5b45");
  const tip = tone("#b9a486");

  for (const side of [1, -1])
    mesher.tube(
      Array.from({ length: steps + 1 }, (_, index) => {
        const share = index / steps;

        return plan.onHead(
          side * (0.045 + share * 0.12),
          0.09 + Math.sin(share * 1.8) * 0.34,
          0.06 - share * share * 0.36,
        );
      }),
      (share) => {
        const ridge = fine ? 1 + 0.06 * Math.sin(share * 90) : 1;

        return (0.042 * (1 - share) ** 0.7 + 0.006) * ridge * plan.headSize;
      },
      fine ? 12 : 6,
      (share) => ({
        color: root.clone().lerp(tip, share),
        bound: rigid(boneIndex("head")),
        gloss: 0.3,
      }),
    );

  for (const [x, z, length] of [
    [0, 0.33, 0.24],
    [0.022, 0.31, 0.2],
    [-0.022, 0.31, 0.2],
    [0, 0.28, 0.18],
  ] as const)
    mesher.tube(
      [0, 0.5, 1].map((share) => plan.onHead(x * (1 - share), -0.08 - share * length, z)),
      (share) => (0.024 * (1 - share) + 0.004) * plan.headSize,
      fine ? 8 : 5,
      () => ({ color: tone(coat.wool), bound: rigid(boneIndex("jaw")) }),
    );
}

/** Distance from a point inside the body to its skin in a direction. */
function depth(body: Body, from: Triple, along: Triple) {
  let far = 0.7;

  for (let step = 0; step < 14; step++) far -= body.distance(...add(from, along, far)) * 0.9;

  return far;
}

function addScarf(
  mesher: Mesher,
  body: Body,
  plan: Plan,
  [main, stripe]: readonly [string, string],
  fine: boolean,
) {
  // Cloth does not stretch, so all of it follows one bone.
  const bound = rigid(boneIndex("neck1"));
  const axis = unit(plan.collar.axis);
  const right: Triple = [1, 0, 0];
  const front = cross(right, axis);
  const steps = fine ? 40 : 16;
  const lift = plan.woolLength * 0.85;
  const knit = (share: number) => 1 + (fine ? 0.05 * Math.sin(share * 260) : 0);

  const yarn = (share: number, bands: number) =>
    tone(Math.floor(share * bands) % 3 === 1 ? stripe : main);

  const ring = Array.from({ length: steps + 1 }, (_, index) => {
    const angle = (index / steps) * Math.PI * 2;
    const out = add(add([0, 0, 0], right, Math.cos(angle)), front, Math.sin(angle));

    return add(plan.collar.at, out, depth(body, plan.collar.at, out) + lift);
  });

  for (const slip of [-0.045, 0.045])
    mesher.tube(
      ring.map((point) => add(point, axis, slip)),
      (share) => 0.055 * knit(share),
      fine ? 10 : 6,
      (share) => ({ color: yarn(share, 24), bound }),
      true,
    );

  // One end hangs down over the chest.
  const chest = Array.from({ length: 9 }, (_, index) => {
    const share = index / 8;
    const place = add(plan.collar.at, [0.1 + share * 0.05, -share * 0.42, 0.34], 1);

    return body.snap(place, lift + 0.035);
  });

  mesher.sheet(chest.length, 10, true, (r, c) => {
    const angle = (c / 10) * Math.PI * 2;
    const at = chest[r]!;
    const { x, y, z } = body.gradient(...at);
    const out: Triple = [x, y, z];
    const along = unit(add(chest[Math.min(8, r + 1)]!, chest[Math.max(0, r - 1)]!, -1));
    const side = cross(along, out);
    const thick = r === 0 || r === 8 ? 0.004 : 0.022;

    return {
      at: add(add(at, out, Math.cos(angle) * thick), side, Math.sin(angle) * 0.085),
      color: tone(r % 3 === 1 ? stripe : main),
      bound,
    };
  });
}

function addBlanket(
  mesher: Mesher,
  body: Body,
  plan: Plan,
  stripes: readonly string[],
  fine: boolean,
) {
  const spine = plan.joints.get("spine")!;
  const rows = fine ? 34 : 18;
  const columns = fine ? 27 : 15;
  const lift = plan.woolLength * 0.8;

  mesher.sheet(rows, columns, false, (r, c) => {
    const z = 0.2 - (r / (rows - 1)) * 0.56;
    const angle = (c / (columns - 1) - 0.5) * 3.5;
    const from: Triple = [0, spine[1] - 0.02, z];
    const out: Triple = [Math.sin(angle), Math.cos(angle), 0];
    const edge = r === 0 || c === 0 || r === rows - 1 || c === columns - 1;
    const far = depth(body, from, out);
    const at = add(from, out, far + (edge ? 0 : lift + 0.02));
    const hem = c < 2 || c > columns - 3;
    const band = Math.floor((r / rows) * 8.99);

    return {
      at,
      color: tone(hem ? "#f7ead2" : stripes[band % stripes.length]!),
      bound: body.sample(...add(from, out, far)),
    };
  });
}

const grown: Proportions = { cap: 0, girth: 1, leg: 1, head: 1, shaggy: false };

/** Meshes for a distance from the camera: fewer triangles and layers further away. */
const details = {
  near: { layers: 16, fine: true, depth: 0.6 },
  middle: { layers: 9, fine: false, depth: 0.68 },
  far: { layers: 5, fine: false, depth: 0.9 },
} as const;

export type Detail = keyof typeof details;

export const detailAt = (distance: number): Detail =>
  distance < 8 ? "near" : distance < 24 ? "middle" : "far";

const styles = {
  sheep: { density: [2.4, 2.4, 2.4], droop: 0.25, relief: 0.75 },
  alpaca: { density: [2.3, 1.05, 2.3], droop: 0.6, relief: 0.6 },
} as const;

/** The workshop makes one animal per breed; `copyAnimal` makes more of them. */
export function createWorkshop() {
  const curls = curlTexture();
  const skin = bodyMaterial(curls);
  skin.addEventListener("dispose", () => curls.dispose());

  const fleece = (species: Breed["species"]) => ({
    near: fleeceMaterial(curls, { ...styles[species], ...details.near }),
    middle: fleeceMaterial(curls, { ...styles[species], ...details.middle }),
    far: fleeceMaterial(curls, { ...styles[species], ...details.far }),
  });

  const fleeces = { sheep: fleece("sheep"), alpaca: fleece("alpaca") };

  /** Several breeds differ only in colours and clothes, so they share a body. */
  const bodies = new Map<string, ReturnType<typeof shapeBody>>();

  function shapeBody(species: Breed["species"], proportions: Proportions) {
    const plan = (species === "sheep" ? sheepPlan : alpacaPlan)(proportions);
    const body = createBody(plan.shapes);

    return {
      plan,
      body,
      skins: {
        fine: body.skin(plan.grid),
        simple: body.skin(plan.grid, 1.9),
      },
    };
  }

  function make(breed: Breed) {
    const { species, size = 1 } = breed;
    const proportions = { ...grown, ...breed.build };
    const key = JSON.stringify([species, proportions]);
    const shaped = bodies.get(key) ?? shapeBody(species, proportions);
    bodies.set(key, shaped);
    const { plan, body, skins } = shaped;
    const animal = new Group();
    animal.name = species;

    const bones = new Map(
      boneNames.map((name) => {
        const bone = new Bone();
        const parent = boneParents.get(name);
        const [x, y, z] = plan.joints.get(name)!;
        const [px, py, pz] = parent ? plan.joints.get(parent)! : [0, 0, 0];
        bone.name = name;
        bone.position.set(x - px, y - py, z - pz).multiplyScalar(size);

        return [name, bone] as const;
      }),
    );

    for (const [name, bone] of bones) {
      const parent = boneParents.get(name);
      (parent ? bones.get(parent)! : animal).add(bone);
    }

    animal.updateMatrixWorld(true);
    const skeleton = new Skeleton([...bones.values()]);
    const middle = new Sphere(new Vector3(0, 1.1 * size, 0.2 * size), 1.9 * size);

    function addMesh(name: string, geometry: BufferGeometry, material: MeshStandardMaterial) {
      const mesh = new SkinnedMesh(geometry, material);
      mesh.name = name;
      mesh.castShadow = material === skin;
      mesh.receiveShadow = true;
      // Measuring every pose of every copy would cost far more than a generous guess.
      mesh.boundingSphere = middle;
      animal.add(mesh);
      mesh.bind(skeleton);
    }

    function dress(fine: boolean) {
      const mesher = createMesher();
      addSkin(mesher, fine ? skins.fine : skins.simple, plan, breed);
      addFace(mesher, body, plan, breed, fine);
      addHooves(mesher, plan, breed, fine);
      addBite(mesher, plan);

      if (breed.horns) addHorns(mesher, plan, fine);

      if (breed.goat) addGoat(mesher, plan, breed, fine);

      if (breed.scarf) addScarf(mesher, body, plan, breed.scarf, fine);

      if (breed.blanket) addBlanket(mesher, body, plan, breed.blanket, fine);

      return mesher;
    }

    const fine = dress(true);
    const simple = dress(false);
    addMesh("body near middle", fine.body(size, 0.62), skin);
    addMesh("body far", simple.body(size, 0.85), skin);

    for (const level of ["near", "middle", "far"] as const) {
      const { layers, fine: finely } = details[level];
      const wool = (finely ? fine : simple).fleece(size, layers);
      addMesh(`fleece ${level}`, wool, fleeces[species][level]);
    }

    return animal;
  }

  const fluff = fleeceMaterial(curls, {
    layers: rabbitLayers,
    density: [3.4, 1.7, 3.4],
    droop: 0.35,
    depth: 0.72,
    relief: 0.5,
    rigid: true,
  });

  return {
    make,
    rabbits: rabbits(fluff),
    dispose() {
      for (const material of [skin, fluff, ...Object.values(fleeces).flatMap(Object.values)])
        material.dispose();
    },
  };
}

/** Copies share geometry and materials but move on their own. */
export function copyAnimal(source: Object3D) {
  const copy = clone(source);
  let skeleton: Skeleton | null = null;

  copy.traverse((child) => {
    if (!(child instanceof SkinnedMesh)) return;
    // The clone gives every mesh a skeleton of its own, but one per animal is enough.
    skeleton ??= child.skeleton;
    child.bind(skeleton, child.bindMatrix);
  });

  return copy;
}
