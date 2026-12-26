import { Quaternion, SkinnedMesh, Vector3, type Bone, type Object3D } from "three";
import { angleBetween, type Animal } from "../../herd.ts";
import type { AnimalId } from "../../layout.ts";
import { wearLayers } from "./fleece.ts";
import {
  boneNames,
  boneParents,
  eyeDirection,
  type BoneName,
  type Detail,
  type LegId,
} from "./workshop.ts";

/**
 * Moves the bones of one animal. Everything here works in the coordinates of the animal:
 * +z ahead, y = 0 on the ground. Feet are planted in the world, so they cannot slide.
 */

type Joint = {
  bone: Bone;
  parent: Joint | null;
  /** From the parent, as the body was built. */
  offset: Vector3;
  rest: Vector3;
  /** Position and direction within the animal in the current pose. */
  at: Vector3;
  turn: Quaternion;
};

type Leg = {
  joints: Record<"upper" | "lower" | "cannon" | "hoof", Joint>;
  front: boolean;
  /** Where the gait puts this foot in the cycle, from 0 to 1. */
  phase: number;
  lengths: { upper: number; lower: number; cannon: number };
  /** Where the foot stands in the world. */
  planted: { x: number; z: number; yaw: number };
  /** Set while the foot is in the air. */
  swing: { x: number; z: number; yaw: number; done: number } | null;
  height: number;
};

const xAxis = new Vector3(1, 0, 0);
const yAxis = new Vector3(0, 1, 0);
const zAxis = new Vector3(0, 0, 1);

const swingShare = 0.36;

const ease = (value: number) => {
  const share = Math.max(0, Math.min(1, value));

  return share * share * share * (share * (share * 6 - 15) + 10);
};

/** Moves towards a value without a visible start or stop, whatever the frame rate. */
const follow = (from: number, to: number, speed: number, seconds: number) =>
  from + (to - from) * (1 - Math.exp(-speed * seconds));

type Bend = { chest: number; first: number; other: number; head: number };

/** The neck in the plane of the body: where the lips are for a given bend. */
function lipsAt(chain: { y: number; z: number }[], { chest, first, other, head }: Bend) {
  const angles = [chest, chest + first, chest + first + other, chest + first + 2 * other, head];
  let y = 0;
  let z = 0;

  for (const [index, link] of chain.entries()) {
    const angle = angles[index]!;
    y += link.y * Math.cos(angle) - link.z * Math.sin(angle);
    z += link.y * Math.sin(angle) + link.z * Math.cos(angle);
  }

  return { y, z };
}

/** Finds how far to bend the neck so the lips touch the ground in a natural curve. */
function bendToGround(joints: Map<BoneName, Joint>, tall: boolean) {
  const names = ["chest", "neck1", "neck2", "neck3", "head", "bite"] as const;
  const points = names.map((name) => joints.get(name)!.rest);

  const chain = points.slice(1).map((point, index) => ({
    y: point.y - points[index]!.y,
    z: point.z - points[index]!.z,
  }));

  const start = points[0]!;
  const size = joints.get("neck1")!.rest.y;
  const chest = tall ? 0.16 : 0.24;
  const head = tall ? 1.02 : 0.72;
  const ground = 0.05 * size;
  let best = { chest, first: 0, other: 0, head };
  let bestCost = Infinity;
  let reach = 1;

  for (let first = 0; first <= 2.4; first += 0.04)
    for (let other = -0.4; other <= 0.9; other += 0.04) {
      const { y, z } = lipsAt(chain, { chest, first, other, head });
      const off = (start.y + y - ground) / size;
      const ahead = (start.z + z - joints.get("neck1")!.rest.z) / size - (tall ? 0.42 : 0.5);
      const cost = off * off * 400 + ahead * ahead * 4 + other * other * 0.4;

      if (cost >= bestCost) continue;
      bestCost = cost;
      best = { chest, first, other, head };
      reach = start.z + z;
    }

  return { bend: best, reach };
}

export function createPuppet(
  object: Object3D,
  id: Exclude<AnimalId, "angora">,
  random: () => number,
) {
  const joints = new Map<BoneName, Joint>();

  for (const name of boneNames) {
    // SAFETY: only the workshop uses these names, and it gives them to bones.
    const bone = object.getObjectByName(name) as Bone;
    const parentName = boneParents.get(name);
    const parent = parentName ? joints.get(parentName)! : null;
    const offset = bone.position.clone();
    const rest = parent ? parent.rest.clone().add(offset) : offset.clone();
    joints.set(name, { bone, parent, offset, rest, at: rest.clone(), turn: new Quaternion() });
  }

  const joint = (name: BoneName) => joints.get(name)!;
  const hips = joint("hips");

  const lidAxis = {
    lidL: new Vector3(0, 1, 0).cross(new Vector3(...eyeDirection(1))).normalize(),
    lidR: new Vector3(0, 1, 0).cross(new Vector3(...eyeDirection(-1))).normalize(),
  };

  const tall = id === "alpaca";
  const { bend, reach } = bendToGround(joints, tall);
  const size = hips.rest.y / (tall ? 1.14 : 0.88);
  const stride = hips.rest.y * 0.86;

  // The order in which a walking sheep lifts its feet
  const gait: [LegId, number][] = [
    ["HL", 0],
    ["FL", 0.25],
    ["HR", 0.5],
    ["FR", 0.75],
  ];

  const legs = gait.map(([id, phase]): Leg => {
    const chain = {
      upper: joint(`upper${id}`),
      lower: joint(`lower${id}`),
      cannon: joint(`cannon${id}`),
      hoof: joint(`hoof${id}`),
    };

    return {
      joints: chain,
      front: id.startsWith("F"),
      phase,
      lengths: {
        upper: chain.upper.rest.distanceTo(chain.lower.rest),
        lower: chain.lower.rest.distanceTo(chain.cannon.rest),
        cannon: chain.cannon.rest.distanceTo(chain.hoof.rest),
      },
      planted: { x: 0, z: 0, yaw: 0 },
      swing: null,
      height: 0,
    };
  });

  let shownDetail: Detail | null = null;
  let coat = 1;

  for (const child of object.children)
    if (child instanceof SkinnedMesh && child.name.startsWith("fleece"))
      wearLayers(child, () => coat);

  const pose = {
    down: 0,
    yaw: 0,
    pitch: 0,
    walk: 0,
    moving: false,
    chew: 0,
    chewing: 0,
    bite: 0,
    cycle: random(),
    clock: random() * 100,
    heading: 0,
  };

  const blink = { wait: random() * 4, shut: 0 };
  const ears = { wait: random() * 4, flick: 0, side: 1 };
  const tail = { wait: random() * 6, wag: 0 };

  const turnX = new Quaternion();
  const turnY = new Quaternion();
  const turnZ = new Quaternion();
  const local = new Quaternion();
  const inverse = new Quaternion();
  const ankle = new Vector3();
  const knee = new Vector3();
  const toKnee = new Vector3();
  const side = new Vector3();
  const elbow = new Vector3();
  const before = new Vector3();
  const after = new Vector3();

  /** Turns a joint against its parent and works out where that puts it. */
  function rotate(target: Joint, pitch: number, yaw = 0, roll = 0) {
    local
      .copy(turnY.setFromAxisAngle(yAxis, yaw))
      .multiply(turnX.setFromAxisAngle(xAxis, pitch))
      .multiply(turnZ.setFromAxisAngle(zAxis, roll));
    target.bone.quaternion.copy(local);
    place(target);
  }

  function place(target: Joint) {
    const { parent } = target;

    if (parent) {
      target.at.copy(target.offset).applyQuaternion(parent.turn).add(parent.at);
      target.turn.copy(parent.turn).multiply(target.bone.quaternion);
    } else {
      target.at.copy(target.bone.position);
      target.turn.copy(target.bone.quaternion);
    }
  }

  /** Points a bone, given where its lower end is in the built body and should be now. */
  function aim(target: Joint, end: Joint, goal: Vector3) {
    before.subVectors(end.rest, target.rest).normalize();
    after.subVectors(goal, target.at).normalize();
    target.turn.setFromUnitVectors(before, after);
    inverse.copy(target.parent!.turn).invert();
    target.bone.quaternion.copy(inverse.multiply(target.turn));
  }

  /** The place below the shoulder or hip where a foot stands at ease. */
  function home(leg: Leg, animal: Animal, ahead: number) {
    const { x, z } = leg.joints.hoof.rest;
    // While grazing, one front foot stands a little ahead of the other.
    const stagger = leg.front ? pose.down * size * (x > 0 ? 0.13 : -0.05) : 0;
    const sin = Math.sin(animal.heading);
    const cos = Math.cos(animal.heading);
    const forward = z + ahead + stagger;

    return {
      x: animal.x + x * cos + forward * sin,
      z: animal.z - x * sin + forward * cos,
      yaw: animal.heading,
    };
  }

  function stepFeet(animal: Animal, turning: number, seconds: number) {
    const moving = animal.speed + Math.abs(turning) * 0.3 * size;
    const active = moving > 0.05;
    const length = stride * (0.55 + 0.45 * Math.min(1, animal.speed / animal.build.speed));
    const pace = active ? Math.min(1.7, Math.max(0.95, moving / length)) : 0;

    // Setting off starts with a hind foot, whatever the last walk ended with.
    if (active && !pose.moving) pose.cycle = 0.999;
    pose.moving = active;
    const last = pose.cycle;
    pose.cycle = (pose.cycle + pace * seconds) % 1;
    // A step in progress speeds up and slows down with the animal.
    const swingTime = Math.min(0.55, active ? swingShare / pace : 0.34);
    let aloft = legs.filter((leg) => leg.swing).length;

    for (const leg of legs) {
      const { planted } = leg;
      const stance = pace ? (1 - swingShare) / pace : 0;
      const goal = home(leg, animal, (animal.speed * stance) / 2);

      if (!leg.swing) {
        const starts = (last - leg.phase + 1) % 1 > (pose.cycle - leg.phase + 1) % 1;
        const off = Math.hypot(goal.x - planted.x, goal.z - planted.z);
        const twisted = Math.abs(angleBetween(planted.yaw, goal.yaw));

        const restless = !active && aloft === 0 && (off > 0.05 * size || twisted > 0.2);

        if (aloft < 2 && ((active && starts) || restless || off > 0.6 * hips.rest.y)) {
          leg.swing = { ...planted, done: 0 };
          aloft++;
        }
      }

      const { swing } = leg;

      if (!swing) {
        leg.height = 0;
        continue;
      }

      const progress = swing.done + seconds / swingTime;
      swing.done = Math.min(1, progress);
      // The body moves on while the foot is in the air.
      const rest = (1 - progress) * swingTime * animal.speed;
      const share = ease(swing.done * 0.94 + 0.06 * swing.done);
      planted.x = swing.x + (goal.x + Math.sin(animal.heading) * rest - swing.x) * share;
      planted.z = swing.z + (goal.z + Math.cos(animal.heading) * rest - swing.z) * share;
      planted.yaw = swing.yaw + angleBetween(swing.yaw, goal.yaw) * share;
      const lift = active ? 0.085 : 0.045;
      leg.height = Math.sin(Math.PI * swing.done ** 0.8) * lift * hips.rest.y;

      if (swing.done === 1) leg.swing = null;
    }
  }

  function poseLeg(leg: Leg, animal: Animal) {
    const { upper, lower, cannon, hoof } = leg.joints;
    const sin = Math.sin(animal.heading);
    const cos = Math.cos(animal.heading);
    const dx = leg.planted.x - animal.x;
    const dz = leg.planted.z - animal.z;
    const inAir = leg.swing ? Math.sin(Math.PI * leg.swing.done) : 0;
    const early = leg.swing ? Math.sin(Math.PI * Math.min(1, leg.swing.done * 1.25)) : 0;
    ankle.set(dx * cos - dz * sin, hoof.rest.y + leg.height, dx * sin + dz * cos);
    place(upper);

    // The lower leg follows the leg as a whole and folds back while the foot is lifted.
    const built = hoof.rest.z - upper.rest.z;
    const lean = Math.atan2(ankle.z - upper.at.z - built, upper.at.y - ankle.y);
    const fold = leg.front ? 0.85 : 0.5;
    const angle = -lean * (leg.front ? 0.95 : 0.7) + early * fold;
    toKnee.subVectors(cannon.rest, hoof.rest).applyAxisAngle(xAxis, angle);
    knee.copy(ankle).add(toKnee);

    const { upper: a, lower: b, cannon: length } = leg.lengths;

    // A long step straightens the lower leg towards the hip until the foot is in reach.
    for (let tries = 0; tries < 8 && knee.distanceTo(upper.at) > (a + b) * 0.995; tries++) {
      side.subVectors(upper.at, ankle).setLength(length * 0.25);
      toKnee.add(side).setLength(length);
      knee.copy(ankle).add(toKnee);
    }

    const whole = side.subVectors(knee, upper.at).length();
    const reached = Math.min(whole, (a + b) * 0.999);
    side.normalize();

    if (reached < whole) knee.copy(upper.at).addScaledVector(side, reached);
    const along = (a * a - b * b + reached * reached) / (2 * reached);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    // Elbows point back, stifles point ahead.
    elbow.set(0, 0, leg.front ? -1 : 1);
    elbow.addScaledVector(side, -elbow.dot(side)).normalize().multiplyScalar(out);
    elbow.addScaledVector(side, along).add(upper.at);

    aim(upper, lower, elbow);
    place(lower);
    aim(lower, cannon, knee);
    place(cannon);
    aim(cannon, hoof, ankle);
    place(hoof);

    // The hoof lies flat on the ground and points down in the air.
    hoof.turn
      .copy(turnY.setFromAxisAngle(yAxis, angleBetween(animal.heading, leg.planted.yaw)))
      .multiply(turnX.setFromAxisAngle(xAxis, early * 0.75 - (inAir - early) * 0.2));
    inverse.copy(cannon.turn).invert();
    hoof.bone.quaternion.copy(inverse.multiply(hoof.turn));
  }

  function fidget(seconds: number) {
    blink.wait -= seconds;

    if (blink.wait < 0) {
      blink.wait = 1.5 + random() * 5;
      blink.shut = 1;
    }

    blink.shut = Math.max(0, blink.shut - seconds * 5);
    ears.wait -= seconds;

    if (ears.wait < 0) {
      ears.wait = 1 + random() * 5;
      ears.flick = 1;
      ears.side = random() < 0.5 ? 1 : -1;
    }

    ears.flick = Math.max(0, ears.flick - seconds * 2.4);
    tail.wait -= seconds;

    if (tail.wait < 0) {
      tail.wait = 3 + random() * 9;
      tail.wag = 1;
    }

    tail.wag = Math.max(0, tail.wag - seconds * 0.7);
  }

  function apply(animal: Animal) {
    const { clock, cycle } = pose;
    const wave = cycle * Math.PI * 2;
    const down = ease(pose.down);
    const walking = pose.walk;
    const breath = Math.sin(clock * 1.7) * 0.004 * size;
    const calm = 1 - down;

    // Trunk: two small bobs per stride, hips and shoulders swaying against each other
    hips.bone.position.copy(hips.offset);
    hips.bone.position.y +=
      breath - down * 0.035 * size + walking * (Math.sin(wave * 2) * 0.012 - 0.014) * size;
    hips.bone.position.x += Math.sin(wave) * walking * 0.014 * size;
    rotate(hips, down * 0.03, Math.sin(wave) * walking * 0.045, Math.cos(wave) * walking * 0.03);
    rotate(joint("spine"), bend.chest * 0.4 * down, -Math.sin(wave) * walking * 0.04);
    rotate(
      joint("chest"),
      bend.chest * 0.6 * down - 0.03 * down,
      -Math.sin(wave) * walking * 0.04,
      -Math.cos(wave) * walking * 0.05,
    );

    // Tearing at the grass: a short pull back and to the side with every mouthful
    const pull = Math.max(0, Math.sin(clock * 4.1)) ** 2 * pose.bite;
    const browse = Math.sin(clock * 0.9) * pose.bite;
    const nod = Math.sin(wave * 2 + 0.6) * walking * 0.035;
    const lower = walking * (tall ? 0.05 : 0.16) * calm;
    const { yaw } = pose;
    const sway = browse * 0.05;

    rotate(
      joint("neck1"),
      bend.first * down + lower + nod - pull * 0.05 + pose.pitch * 0.2,
      yaw * 0.24 + sway,
    );
    rotate(joint("neck2"), bend.other * down + pose.pitch * 0.2 - pull * 0.02, yaw * 0.24);
    rotate(joint("neck3"), bend.other * down + nod * 0.5, yaw * 0.22);
    const neckPitch = bend.chest + bend.first + 2 * bend.other;
    rotate(
      joint("head"),
      (bend.head - neckPitch) * down - lower * 0.8 - nod + pose.pitch * 0.6 - pull * 0.1,
      yaw * 0.3 + sway,
      yaw * 0.06 + Math.sin(clock * 0.6) * 0.03 * calm + pull * 0.07,
    );

    // Jaws grind sideways rather than open and shut.
    const grind = pose.chewing;
    const open = (0.5 - 0.5 * Math.cos(grind)) * pose.chew;
    rotate(joint("jaw"), open * 0.24, Math.sin(grind) * 0.13 * pose.chew, 0);
    rotate(joint("bite"), open * 0.3, Math.sin(grind) * 0.35 * pose.chew);
    joint("bite").bone.scale.setScalar(Math.max(0.001, pose.bite * 0.7 + pose.chew * 0.3));

    // Ears, eyelids and tail
    const flick = Math.sin(ears.flick * Math.PI * 3) * ears.flick;

    for (const [name, direction] of [
      ["earL", 1],
      ["earR", -1],
    ] as const) {
      const own = ears.side === direction ? flick : 0;
      const listen = Math.sin(clock * 0.37 + direction) * 0.1;
      rotate(
        joint(name),
        own * 0.25 - down * 0.65,
        direction * (0.12 * down + listen + own * 0.4),
        direction * (-0.12 * down - 0.05 * walking + own * 0.35),
      );
    }

    const shut = Math.sin(Math.min(1, blink.shut) * Math.PI);
    const drowsy = 0.12 + pose.chew * 0.08 + down * 0.05;

    for (const name of ["lidL", "lidR"] as const)
      joint(name).bone.quaternion.setFromAxisAngle(lidAxis[name], drowsy + (1.25 - drowsy) * shut);

    const wag = Math.sin(clock * 15) * Math.sin(tail.wag * Math.PI);
    rotate(joint("tail1"), wag * 0.05, wag * 0.3, Math.sin(wave) * walking * 0.08);
    rotate(joint("tail2"), 0, wag * 0.4, Math.sin(wave + 0.6) * walking * 0.1);

    for (const leg of legs) poseLeg(leg, animal);
  }

  function targets({ activity, gaze, speed, build }: Animal) {
    const { kind } = activity;

    return {
      down: kind === "lower" || kind === "eat" ? 1 : 0,
      yaw: gaze.yaw,
      pitch: gaze.pitch,
      walk: Math.min(1, speed / build.speed),
      chew: kind === "eat" ? 0.75 : kind === "chew" ? 1 : 0,
      bite: kind === "eat" ? 1 : 0,
    };
  }

  return {
    object,
    build: {
      width: 0.47 * size,
      length: 0.83 * size,
      head: 0.98 * size,
      headWidth: 0.26 * size,
      reach,
      speed: 0.58 * (0.4 + 0.6 * size) * (tall ? 1.12 : 1),
    },
    groom(share: number) {
      coat = share;
    },
    /** Takes a natural still pose at once. */
    hold(animal: Animal) {
      const { down, yaw, pitch, chew, bite } = targets(animal);
      Object.assign(pose, { down, yaw: yaw * (1 - down), pitch, walk: 0, chew: chew * 0.3, bite });
      pose.clock = 0;
      pose.heading = animal.heading;
      blink.shut = ears.flick = tail.wag = 0;

      for (const leg of legs) {
        leg.swing = null;
        leg.height = 0;
        leg.planted = home(leg, animal, 0);
      }

      apply(animal);
    },
    update(animal: Animal, seconds: number) {
      const to = targets(animal);
      const turning = seconds > 0 ? angleBetween(pose.heading, animal.heading) / seconds : 0;
      pose.heading = animal.heading;
      pose.clock += seconds;
      // The head goes down in the time the herd allows for it.
      pose.down = Math.max(0, Math.min(1, pose.down + (to.down * 2 - 1) * (seconds / 1.1)));
      pose.yaw = follow(pose.yaw, to.yaw * (1 - pose.down), 2.6, seconds);
      pose.pitch = follow(pose.pitch, to.pitch, 2.6, seconds);
      pose.walk = follow(pose.walk, to.walk, 5, seconds);
      pose.chew = follow(pose.chew, to.chew, 4, seconds);
      pose.bite = follow(pose.bite, to.bite, 5, seconds);
      pose.chewing += seconds * (pose.bite > 0.5 ? 11 : 8.5);
      fidget(seconds);
      stepFeet(animal, turning, seconds);
      apply(animal);
    },
    /** Shows only the meshes made for this distance. */
    setDetail(level: Detail) {
      if (level === shownDetail) return;
      shownDetail = level;

      for (const child of object.children)
        if (child instanceof SkinnedMesh) child.visible = child.name.includes(level);
    },
  };
}
