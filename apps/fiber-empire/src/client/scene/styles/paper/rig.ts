import { Box3, Matrix4, Mesh, Vector3, type Object3D } from "three";
import { beats, bendLeg, createGait, ease, reachDown, type Leg } from "../gait.ts";
import { lowered, type Animal, type Build } from "../../herd.ts";
import type { AnimalId } from "../../layout.ts";
import type { Puppet } from "../style.ts";

/** Brings an animal model to life by turning its named joints. */

type LegJoints = { upper: Object3D; lower: Object3D; foot: Object3D };

type Rig = {
  body: Object3D;
  /** The size of the model; joints are measured before scaling. */
  size: number;
  neck: [Object3D, Object3D, Object3D];
  mouth: { y: number; z: number };
  legs: Record<Leg, LegJoints>;
};

/** Finds the joints by the names that `animals.ts` gives them. */
function findRig(object: Object3D): Rig {
  const find = (name: string) => object.getObjectByName(name)!;
  const body = find("body");
  const neck = find("neck");
  const upperNeck = find("neck-upper");
  const head = find("head");
  const mouth = find("mouth");

  const leg = (name: Leg): LegJoints => ({
    upper: find(name),
    lower: find(`${name}-lower`),
    foot: find(`${name}-foot`),
  });

  return {
    body,
    size: body.scale.x,
    neck: [neck, upperNeck, head],
    mouth: { y: mouth.position.y * head.scale.y, z: mouth.position.z * head.scale.z },
    legs: {
      "hind-left": leg("hind-left"),
      "front-left": leg("front-left"),
      "hind-right": leg("hind-right"),
      "front-right": leg("front-right"),
    },
  };
}

/** How the body tips forward while the head is at the grass. */
const grazing = { pitch: 0.05, drop: 0.012 };
const headDown = 1.05;

/** The mouth follows the grass down while it gets shorter. */
const mouthHeights = { tall: 0.16, short: 0.07 };

function grazePose({ body, size, neck, mouth }: Rig, height: number) {
  const [lower, upper, head] = neck;
  const { y, z } = lower.position;

  return reachDown(
    {
      base: {
        y: body.position.y / size - grazing.drop + y - Math.sin(grazing.pitch) * z,
        z: z + Math.sin(grazing.pitch) * y,
      },
      lower: upper.position.z,
      upper: head.position.z,
      mouth,
    },
    height / size,
    headDown,
  );
}

const trunkOf = ({ body }: Rig) => body.children.find((child) => child instanceof Mesh);

/** Reads an animal's measurements from its model. */
function measure(object: Object3D, rig: Rig, speed: number): Build {
  const box = new Box3();
  const trunk = trunkOf(rig);

  if (trunk instanceof Mesh) {
    trunk.geometry.computeBoundingBox();
    box.copy(trunk.geometry.boundingBox!);
    box.min.multiplyScalar(rig.size);
    box.max.multiplyScalar(rig.size);
  }

  const width = box.max.x * 0.95;
  const length = Math.max(width, box.max.z);

  object.updateMatrixWorld(true);
  const head = rig.neck[2].getWorldPosition(new Vector3());

  return {
    width,
    length,
    head: head.z + 0.18 * rig.size,
    headWidth: 0.18 * rig.size,
    reach: grazePose(rig, mouthHeights.short).mouth.z * rig.size,
    speed: speed * Math.sqrt(rig.size),
  };
}

/** A short movement that starts at random moments, like a blink. Runs from 0 to 1. */
function twitch(random: () => number, seconds: number, pause: [number, number]) {
  const next = () => pause[0] + random() * (pause[1] - pause[0]);
  let wait = next();

  return (passed: number) => {
    wait -= passed;

    if (wait > 0) return 0;
    const progress = -wait / seconds;

    if (progress >= 1) wait = next();

    return Math.sin(Math.PI * Math.min(1, progress));
  };
}

/** Units per second at full size. */
const walkingSpeed = { sheep: 0.52, alpaca: 0.62, goat: 0.6 };

export function createPuppet(
  object: Object3D,
  id: Exclude<AnimalId, "angora">,
  random: () => number,
): Puppet {
  const rig = findRig(object);
  const { body, size, neck, legs } = rig;
  const trunk = trunkOf(rig);
  const [lowerNeck, upperNeck, head] = neck;
  const height = body.position.y;
  const { x: restX, z: restZ } = body.position;
  const find = (name: string) => object.getObjectByName(name);
  const jaw = find("jaw");
  const tail = find("tail");
  const dangle = find("dangle");
  const lids = [find("lid-left"), find("lid-right")];
  const ears = [find("ear-left"), find("ear-right")];

  const rest = {
    lower: lowerNeck.rotation.x,
    upper: lowerNeck.rotation.x + upperNeck.rotation.x,
    head: lowerNeck.rotation.x + upperNeck.rotation.x + head.rotation.x,
  };

  const tall = grazePose(rig, mouthHeights.tall);
  const short = grazePose(rig, mouthHeights.short);

  const bones = {
    "hind-left": bonesOf("hind-left"),
    "front-left": bonesOf("front-left"),
    "hind-right": bonesOf("hind-right"),
    "front-right": bonesOf("front-right"),
  };

  function bonesOf(leg: Leg) {
    const { upper, lower, foot } = legs[leg];
    upper.rotation.order = "ZXY";
    const ankle: unknown = upper.userData.ankle;

    return {
      upper: -lower.position.y,
      lower: -foot.position.y,
      ankle: typeof ankle === "number" ? ankle : 0.1,
      home: { x: upper.position.x * size, z: upper.position.z * size },
    };
  }

  const longLeg = bones["front-left"].upper + bones["front-left"].lower;

  const gait = createGait(
    {
      "hind-left": bones["hind-left"].home,
      "front-left": bones["front-left"].home,
      "hind-right": bones["hind-right"].home,
      "front-right": bones["front-right"].home,
    },
    longLeg * size * 0.92,
    { x: 0, z: 0, heading: 0, speed: 0, turning: 0 },
  );

  const blink = twitch(random, 0.2, [1.5, 5]);
  const flicks = [twitch(random, 0.28, [1.5, 9]), twitch(random, 0.28, [1.5, 9])];
  const wag = twitch(random, 1.4, [3, 12]);
  const rip = twitch(random, 0.45, [0.7, 1.5]);
  let time = random() * 100;
  const now = { yaw: 0, pitch: 0, chew: 0, nibble: 0, grass: 1 };
  const inverse = new Matrix4();
  const target = new Vector3();

  function pose(animal: Animal, seconds: number) {
    const { activity, gaze } = animal;
    const settle = seconds ? Math.min(1, seconds * 4) : 1;
    const eating = activity.kind === "eat";
    now.yaw += (gaze.yaw - now.yaw) * settle * 0.7;
    now.pitch += (gaze.pitch - now.pitch) * settle * 0.7;
    now.chew += (Number(activity.kind === "chew") - now.chew) * settle;
    now.nibble += (Number(eating) - now.nibble) * settle;

    if ("tuft" in activity) now.grass += (activity.tuft.height - now.grass) * settle;
    const down = ease(Math.min(1, Math.max(0, lowered(animal))));
    const { pace, phase } = gait;
    const beat = phase * Math.PI * 2;
    const idle = 1 - pace;

    // The body leans over the feet that carry it and dips twice per stride.
    body.position.set(
      restX - (Math.cos(beat + 0.16) * 0.022 * pace - Math.sin(time * 0.45) * 0.012 * idle) * size,
      height +
        (Math.sin(beat * 2) * 0.012 * pace -
          0.028 * pace +
          Math.sin(time * 1.7) * 0.004 * idle -
          grazing.drop * down) *
          size,
      restZ,
    );
    body.rotation.set(
      grazing.pitch * down + Math.sin(beat * 2 + 1) * 0.014 * pace,
      Math.sin(beat) * 0.035 * pace,
      Math.cos(beat + 0.16) * 0.035 * pace,
    );
    body.updateMatrix();
    inverse.copy(body.matrix).invert();

    // Neck and head
    const graze = (part: "lower" | "upper" | "head") => {
      const share = Math.min(1, Math.max(0, now.grass));
      const low = short[part] + (tall[part] - short[part]) * share;

      return rest[part] + (low - rest[part]) * down;
    };

    const nod = Math.sin(beat * 2 + 0.9) * 0.045 * pace;
    const tug = rip(seconds) * now.nibble;
    const chewing = time * (11 + 5 * now.nibble);
    const mouthful = Math.max(now.chew, now.nibble);
    const look = 1 - down;
    const yaw = now.yaw * look;
    const pitch = now.pitch * look;
    const lowerPitch = graze("lower") + nod - tug * 0.035;
    const upperPitch = graze("upper") + nod * 0.5 - tug * 0.05;
    const headPitch = graze("head") + pitch - nod * 0.6 - tug * 0.13;
    const browse = Math.sin(time * 0.9) * 0.05 * now.nibble;
    lowerNeck.rotation.set(lowerPitch - body.rotation.x, yaw * 0.3 + browse, 0, "YXZ");
    upperNeck.rotation.set(upperPitch - lowerPitch, yaw * 0.2 + browse, 0, "YXZ");
    // The head turns around the vertical, whatever the neck does.
    head.rotation.set(
      headPitch - upperPitch + Math.sin(chewing) * 0.012 * mouthful,
      yaw * 0.25 * Math.cos(upperPitch),
      yaw * 0.6 * Math.sin(-upperPitch) + tug * 0.12 * Math.sin(time * 3),
      "XYZ",
    );

    // Jaws grind sideways in a circle.
    jaw?.rotation.set(
      (0.1 + Math.sin(chewing) * 0.12) * mouthful,
      Math.cos(chewing) * 0.13 * mouthful,
      Math.cos(chewing) * 0.06 * mouthful,
    );

    const closed = blink(seconds);

    for (const lid of lids) if (lid) lid.rotation.x = -1.4 + closed * 3;

    for (const [index, ear] of ears.entries()) {
      const side = index ? -1 : 1;

      ear?.rotation.set(
        Math.sin(chewing) * 0.03 * mouthful,
        -side * 0.25 * down,
        side * (flicks[index]!(seconds) * 0.5 - 0.12 * down - nod),
      );
    }

    tail?.rotation.set(
      0.05 * pace,
      0,
      Math.sin(time * 16) * 0.4 * wag(seconds) + Math.sin(beat) * 0.12 * pace,
    );

    if (dangle) dangle.rotation.x = -lowerPitch - nod * 2;

    // Legs
    const sin = Math.sin(animal.heading);
    const cos = Math.cos(animal.heading);

    for (const leg of beats) {
      const { upper, lower, foot } = legs[leg];
      const { upper: a, lower: b, ankle } = bones[leg];
      const step = gait.feet[leg];
      const x = step.x - animal.x;
      const z = step.z - animal.z;
      const lifted = step.lift * (0.1 + 0.05 * (longLeg - 0.67));
      target
        .set(x * cos - z * sin, (ankle + lifted) * size, x * sin + z * cos)
        .applyMatrix4(inverse)
        .sub(upper.position);
      const bend = bendLeg(a, b, target, leg.startsWith("front") ? 1 : -1);
      upper.rotation.set(bend.upper, 0, bend.roll);
      lower.rotation.x = bend.lower;
      foot.rotation.set(
        -(body.rotation.x + bend.upper + bend.lower) + step.lift * 0.55,
        0,
        -bend.roll - body.rotation.z,
      );
    }
  }

  return {
    object,
    build: measure(object, rig, walkingSpeed[id]),
    groom(coat) {
      const thick = 0.78 + 0.26 * coat;
      trunk?.scale.set(thick, thick, 0.9 + 0.12 * coat);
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
