import {
  Euler,
  Quaternion,
  Vector3,
  type Bone,
  type Object3D,
  type PerspectiveCamera,
} from "three";
import type { Animal } from "../../herd.ts";
import type { AnimalId } from "../../layout.ts";
import { beats, createGait } from "../gait.ts";
import type { Puppet } from "../style.ts";
import { findPuppet } from "./toys.ts";

/** A value that lags behind its goal and swings past it, like something soft. */
function spring(stiffness: number, damping: number, value = 0) {
  let speed = 0;

  return {
    get value() {
      return value;
    },
    settle(goal: number) {
      value = goal;
      speed = 0;
    },
    step(goal: number, seconds: number) {
      // Small steps keep stiff springs stable on slow frames.
      const parts = Math.ceil(seconds / 0.012);

      for (let part = 0; part < parts; part++) {
        speed += ((goal - value) * stiffness - speed * damping) * (seconds / parts);
        value += speed * (seconds / parts);
      }

      return value;
    },
  };
}

const down = new Vector3(0, -1, 0);
const closeView = 21;

/** Seconds from one mouthful to the next. */
const biteSeconds = 0.95;

/** Pulls the strings: turns what an animal does into bone positions. */
export function createPuppet(
  object: Object3D,
  id: Exclude<AnimalId, "angora">,
  random: () => number,
): Puppet {
  const tall = id === "alpaca";
  const { mesh, rig } = findPuppet(object);
  const { size, detail } = rig;

  // Loops cost the most triangles: draw coarse ones far away and none for shadows.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // SAFETY: the farm renders with one perspective camera only.
    const view = (camera as PerspectiveCamera).position;
    const near = view.distanceTo(object.position) < closeView;
    mesh.geometry.setDrawRange(
      near ? 0 : detail.near,
      near ? detail.near + detail.body : detail.body + detail.far,
    );
  };

  mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(detail.near, detail.body);

  const bones = new Map(mesh.skeleton.bones.map((bone) => [bone.name, bone]));
  const bone = (name: string): Bone => bones.get(name)!;

  const [body, neck, nape, head, jaw, straw] = [
    bone("body"),
    bone("neck"),
    bone("nape"),
    bone("head"),
    bone("jaw"),
    bone("straw"),
  ];

  const [earL, earR, tail, scarf] = [bone("earL"), bone("earR"), bone("tail"), bone("scarf")];
  const jawRest = jaw.position.clone();
  const [width, length] = rig.stance;

  const limb = (name: string, x: number, z: number) => ({
    leg: bone(`leg${name}`),
    foot: bone(`foot${name}`),
    hip: new Vector3(x, rig.hip, z),
    home: { x: x * size, z: z * size },
  });

  const limbs = {
    "hind-left": limb("LH", width, -length),
    "front-left": limb("LF", width, length),
    "hind-right": limb("RH", -width, -length),
    "front-right": limb("RF", -width, length),
  };

  const gait = createGait(
    {
      "hind-left": limbs["hind-left"].home,
      "front-left": limbs["front-left"].home,
      "hind-right": limbs["hind-right"].home,
      "front-right": limbs["front-right"].home,
    },
    rig.stride,
    { x: 0, z: 0, heading: 0, speed: 0, turning: 0 },
  );

  const lower = spring(tall ? 34 : 46, tall ? 8.2 : 8.4);
  const turn = spring(30, 8);
  const amble = spring(40, 12);
  const lean = spring(60, 9);
  const flopX = spring(95, 7);
  const flopZ = spring(120, 7.5);
  const wag = spring(70, 5);
  const swing = spring(40, 4.5);
  let time = random() * 100;
  let bite = 0;
  let swallow = 0;
  let lastY = 0;
  let coat = 1;

  const rotation = new Quaternion();
  const angles = new Euler();
  const anchor = new Vector3();
  const point = new Vector3();
  const [chestY, chestZ] = rig.chest;
  const upAngle = Math.atan2(rig.raised[1] - chestZ, rig.raised[0] - chestY);
  const upLength = Math.hypot(rig.raised[1] - chestZ, rig.raised[0] - chestY);

  function pose(animal: Animal, seconds: number, still: boolean) {
    const { activity, gaze } = animal;
    time += still ? 0 : seconds;

    const grazing = activity.kind === "eat";
    bite = grazing ? (bite + seconds / biteSeconds) % 1 : 0;
    const wantsDown = grazing || activity.kind === "lower" ? 1 : 0;
    const chewing = grazing || activity.kind === "lift" || activity.kind === "chew";
    const chew = chewing && !still ? Math.sin(time * (tall ? 10.5 : 13)) : 0;
    // Every bite ends with a short tug that tears the yarn off.
    const tug = grazing && !still ? Math.max(0, Math.sin((bite - 0.45) * 6.5)) ** 2 : 0;

    if (still) {
      gait.stand(animal);

      for (const item of [amble, lean, wag, flopX, flopZ, swing]) item.settle(0);
      lower.settle(wantsDown);
      turn.settle(gaze.yaw);
    } else {
      gait.step(seconds, animal);
      lower.step(wantsDown, seconds);
      turn.step(gaze.yaw * (1 - wantsDown), seconds);
      amble.step(Math.min(1, animal.speed / (0.55 * size)), seconds);
    }

    const nod = lower.value;
    const walk = amble.value;
    // Counted from when the left hind foot lifts.
    const step = (gait.phase - 0.7) * Math.PI * 2;
    const breath = still ? 0 : Math.sin(time * 1.9) * 0.012;
    const bounce = Math.cos(step * 2) * walk;

    // Body: rolls from side to side, squashes as feet land and bows down to eat.
    const squash = 1 - bounce * 0.032 + breath;
    const waddle = Math.sin(step) * walk * (tall ? 0.055 : 0.085);
    body.position.set(
      Math.sin(step) * walk * -0.025,
      rig.middle + bounce * 0.022 - nod * (tall ? 0.05 : 0.06),
      tug * -0.03,
    );
    body.rotation.set(
      nod * (tall ? 0.07 : 0.13) + bounce * 0.012,
      Math.cos(step) * walk * 0.03,
      waddle,
    );
    const thick = 0.8 + 0.22 * coat;
    body.scale.set(
      (1 + (1 - squash) * 0.7) * thick,
      squash * thick,
      (1 + (1 - squash) * 0.5) * (0.9 + 0.1 * coat),
    );
    body.updateMatrix();

    // Feet stay where they were put; legs aim at them from the moving hips.
    const sin = Math.sin(animal.heading);
    const cos = Math.cos(animal.heading);

    for (const beat of beats) {
      const { leg, foot, hip } = limbs[beat];
      const { x, z, lift, step: progress } = gait.feet[beat];
      const dx = x - animal.x;
      const dz = z - animal.z;
      foot.position.set(
        (dx * cos - dz * sin) / size,
        lift * (tall ? 0.16 : 0.13),
        (dx * sin + dz * cos) / size,
      );
      foot.rotation.x = progress === null ? 0 : Math.sin(progress * Math.PI * 2) * 0.42;
      leg.position
        .copy(hip)
        .setY(hip.y - rig.middle)
        .applyMatrix4(body.matrix);
      point
        .copy(foot.position)
        .setY(foot.position.y + rig.ankle)
        .sub(leg.position);
      const reach = point.length();
      leg.quaternion.setFromUnitVectors(down, point.divideScalar(reach));
      const stretch = reach / (rig.hip - rig.ankle);
      leg.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
    }

    // Neck: swings around its sewn end, from the raised to the lowered head.
    anchor.set(0, chestY - rig.middle, chestZ).applyMatrix4(body.matrix);
    const lowY = rig.lowered[0] - anchor.y;
    const lowZ = rig.lowered[1] - anchor.z;
    const lowAngle = Math.atan2(lowZ, lowY);
    const lowLength = Math.hypot(lowZ, lowY);
    const lookUp = Math.sin(time * 0.7) * 0.03 * (1 - nod);

    const pitch =
      upAngle + (lowAngle - upAngle) * nod + bounce * 0.03 - tug * (tall ? 0.09 : 0.14) + lookUp;

    const reach = upLength + (lowLength - upLength) * nod;
    const swivel = turn.value * 0.3;
    const bend = pitch - upAngle;
    neck.position.copy(anchor);
    neck.rotation.set(bend * (tall ? 0.94 : 0.7), swivel * 0.5, waddle * 0.5);
    point
      .set(
        Math.sin(swivel) * Math.sin(pitch) * reach,
        Math.cos(pitch) * reach,
        Math.cos(swivel) * Math.sin(pitch) * reach,
      )
      .add(anchor);
    head.position.copy(point);
    // The nape bulges outwards half way down, so the neck makes an arch.
    const arch = Math.sin(Math.min(1, Math.max(0, nod)) * Math.PI * 0.62) * (tall ? 0.13 : 0.05);
    nape.position
      .copy(anchor)
      .lerp(point, 0.5)
      .add(anchor.set(0, Math.sin(pitch) * arch, -Math.cos(pitch) * arch));
    nape.rotation.set(bend * (tall ? 1.05 : 0.85), swivel, 0);

    const headPitch =
      rig.nod * nod + tug * 0.12 + chew * 0.02 - bounce * 0.035 + lookUp * 0.6 + lean.value * 0.05;

    const sway = grazing && !still ? Math.sin(time * 2.1) * 0.12 : 0;
    angles.set(headPitch, turn.value * 0.85 + sway, waddle * -0.5 + sway * 0.4, "YXZ");
    head.quaternion.copy(rotation.setFromEuler(angles));

    // Grinding goes sideways as much as up and down.
    jaw.position.copy(jawRest);
    jaw.position.y -= chewing && !still ? 0.022 + chew * 0.022 : 0;
    jaw.position.x += chewing && !still ? Math.cos(time * (tall ? 5.25 : 6.5)) * 0.022 : 0;

    swallow = grazing
      ? Math.min(1, swallow + seconds * 2)
      : chewing
        ? Math.max(0, swallow - seconds * 0.32)
        : 0;
    straw.scale.setScalar(Math.max(0.001, still && grazing ? 1 : swallow));
    straw.rotation.set(chew * 0.16, 0, Math.cos(time * 6.5) * 0.14 * (still ? 0 : 1));

    // Ears, tail and scarf lag behind the head and body.
    const speedY = still || !seconds ? 0 : (head.position.y - lastY) / seconds;
    lastY = head.position.y;

    if (!still) {
      flopX.step(-headPitch * 0.45, seconds);
      flopZ.step(Math.max(-0.7, Math.min(0.7, speedY * 0.55 + bounce * 0.12)), seconds);
      lean.step(animal.speed, seconds);
      const wagging = chewing ? Math.sin(time * 9) * 0.28 : Math.sin(time * 1.3) * 0.06;
      wag.step(wagging + waddle * 2.2, seconds);
      swing.step(-pitch + upAngle + bounce * 0.12, seconds);
    } else {
      flopX.settle(-headPitch * 0.45);
      swing.settle(-pitch + upAngle);
    }

    const droop = rig.droop - flopZ.value * (tall ? 0.35 : 1);
    earL.rotation.set(flopX.value, 0, -droop);
    earR.rotation.set(flopX.value, 0, droop);
    tail.rotation.set(-0.15 - Math.abs(wag.value) * 0.2, 0, wag.value);
    scarf.rotation.x = Math.max(-1.5, Math.min(0.4, swing.value * 0.9));
    scarf.rotation.z = waddle * -2;
  }

  return {
    object,
    build: {
      width: 0.52 * size,
      length: 0.88 * size,
      head: (tall ? 0.95 : 1.02) * size,
      headWidth: 0.28 * size,
      reach: rig.reach,
      speed: (tall ? 0.8 : 0.66) * Math.sqrt(size),
    },
    groom(share) {
      coat = share;
    },
    hold: (animal) => pose(animal, 0, true),
    update: (animal, seconds) => pose(animal, seconds, false),
  };
}
