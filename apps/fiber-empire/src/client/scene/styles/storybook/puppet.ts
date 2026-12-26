import type { Object3D } from "three";
import { lowered, type Animal } from "../../herd.ts";
import type { AnimalId } from "../../layout.ts";
import { beats, createGait, ease } from "../gait.ts";
import type { Puppet } from "../style.ts";

/** Poses one illustrated animal: big nods, hops and blinks rather than fine movement. */
export function createPuppet(
  object: Object3D,
  id: Exclude<AnimalId, "angora">,
  random: () => number,
): Puppet {
  const tall = id === "alpaca";
  const node = (name: string) => object.getObjectByName(name)!;

  const [head, neck, body, tail, jaw, eyes, happy, curls] = [
    node("head"),
    node("neck"),
    node("body"),
    node("tail"),
    node("jaw"),
    node("eyes"),
    node("happy"),
    node("curls"),
  ];

  const ears = [node("ear-1"), node("ear1")];
  const size = node("rig").scale.x;
  const middle = body.position.y;
  const reach = tall ? 1.84 : 1.32;
  const raised = tall ? { y: 2.02, z: 0.68 } : { y: 1.12, z: 0.801 };

  const legs = {
    "hind-left": node("leg1,-1"),
    "front-left": node("leg1,1"),
    "hind-right": node("leg-1,-1"),
    "front-right": node("leg-1,1"),
  };

  const homes = {
    "hind-left": { x: 0.265, z: -0.4 },
    "front-left": { x: 0.265, z: 0.4 },
    "hind-right": { x: -0.265, z: -0.4 },
    "front-right": { x: -0.265, z: 0.4 },
  };

  const scaled = (leg: (typeof beats)[number]) => ({
    x: homes[leg].x * size,
    z: homes[leg].z * size,
  });

  const gait = createGait(
    {
      "hind-left": scaled("hind-left"),
      "front-left": scaled("front-left"),
      "hind-right": scaled("hind-right"),
      "front-right": scaled("front-right"),
    },
    0.7 * size,
    { x: 0, z: 0, heading: 0, speed: 0, turning: 0 },
  );

  let time = random() * 100;
  let yaw = 0;

  function pose(animal: Animal, seconds: number) {
    const { activity, gaze } = animal;
    const { pace, phase } = gait;
    const down = ease(Math.min(1, Math.max(0, lowered(animal))));
    const chewing = activity.kind === "chew" || activity.kind === "eat";
    const bite = chewing ? Math.sin(11 * time) : 0;
    yaw += (gaze.yaw - yaw) * (seconds ? Math.min(1, seconds * 3.5) : 1);

    // A little dip announces that it is about to set off.
    const crouch = activity.kind === "stand" ? Math.max(0, 1 - activity.left / 0.26) : 0;
    const hop = Math.abs(Math.sin(phase * Math.PI * 2)) * pace;
    const bob = hop * 0.05 + 0.012 * Math.sin(3 * time) - 0.04 * crouch;
    body.position.y = middle + bob;

    // The head travels in an arc from its raised place to the grass.
    const arc = Math.sin(down * Math.PI) * (tall ? 0.41 : 0.07);
    head.position.set(
      0,
      raised.y + (head.scale.x * 0.402 - raised.y) * down + bob + 0.019 * bite,
      raised.z * (1 - down) + (reach - 0.19 * head.scale.x) * down + arc,
    );
    head.rotation.set(
      0.035 + 0.735 * down + 0.11 * crouch + 0.052 * bite + hop * 0.06 + gaze.pitch * (1 - down),
      (1 - down) * yaw * 0.7,
      0.065 * Math.sin(time * 2.7),
    );
    const dy = head.position.y - middle;
    const dz = head.position.z - neck.position.z;
    neck.rotation.x = Math.atan2(dz, dy);
    neck.scale.y = Math.hypot(dy, dz);

    tail.rotation.y = 0.35 * Math.sin(5 * time) + 0.21 * Math.sin(9 * time);
    curls.position.y = 0.018 * Math.sin(time * 6) * pace + bite * 0.009;
    jaw.position.set(bite * 0.02, bite * 0.018, 0);

    // It closes its eyes with pleasure now and then while it chews.
    const closed = chewing && Math.sin(time * 2.7) > -0.5;
    eyes.visible = !closed;
    happy.visible = closed;
    eyes.scale.y = seconds ? Math.max(0.05, Math.min(1, Math.abs(Math.sin(time * 0.91)) * 14)) : 1;

    for (const [index, ear] of ears.entries()) {
      const flick = Math.max(0, Math.cos(time * 2.2 + index)) ** 16;
      ear.rotation.z = (1 - 2 * index) * (0.39 + 0.32 * flick + hop * 0.1);
    }

    const sin = Math.sin(animal.heading);
    const cos = Math.cos(animal.heading);

    for (const beat of beats) {
      const leg = legs[beat];
      const foot = gait.feet[beat];
      const x = (foot.x - animal.x) / size;
      const z = (foot.z - animal.z) / size;
      leg.position.set(x * cos - z * sin, foot.lift * 0.13, x * sin + z * cos);
      leg.rotation.set(
        Math.atan2(homes[beat].z - leg.position.z, middle),
        0,
        Math.atan2(leg.position.x - homes[beat].x, middle),
      );
    }
  }

  return {
    object,
    build: {
      width: 0.58 * size,
      length: 0.84 * size,
      head: (tall ? 0.75 : 0.9) * size,
      headWidth: 0.34 * size,
      reach: reach * size,
      speed: (tall ? 0.72 : 0.62) * Math.sqrt(size),
    },
    groom(coat) {
      const thick = 0.78 + 0.27 * coat;
      body.scale.set(thick, thick, 0.88 + 0.14 * coat);
    },
    hold(animal) {
      gait.stand(animal);
      pose(animal, 0);
    },
    update(animal, seconds) {
      time += seconds;
      gait.step(seconds, animal);
      pose(animal, seconds);
    },
  };
}
