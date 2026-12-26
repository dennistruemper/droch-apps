import { Group, type Object3D } from "three";
import { lowered, type Animal } from "../herd.ts";
import type { Triple } from "../shapes.ts";
import type { Puppet } from "./style.ts";

/**
 * Angora bunnies. All styles share the joints and the way they hop; a style only turns
 * the blobs of a joint into its own material.
 */

export type Blob<Tint> = {
  /** Fluff grows and gets brushed off; beads are eyes and noses. */
  kind: "fluff" | "skin" | "bead";
  tint: Tint;
  at: Triple;
  size: Triple;
};

export type Palette<Tint> = Record<"coat" | "face" | "inner" | "eye" | "nose" | "glint", Tint> & {
  size?: number;
};

type Tailor<Tint> = (blobs: Blob<Tint>[]) => Object3D;

export function buildRabbit<Tint>(palette: Palette<Tint>, tailor: Tailor<Tint>): Object3D {
  const { coat, face, inner, eye, nose, glint, size = 1 } = palette;

  const blob = (kind: Blob<Tint>["kind"], tint: Tint, at: Triple, radii: Triple): Blob<Tint> => ({
    kind,
    tint,
    at,
    size: radii,
  });

  function joint(name: string, at: Triple, blobs: Blob<Tint>[], ...children: Object3D[]) {
    const node = new Group();
    node.name = name;
    node.position.set(...at);

    if (blobs.length) node.add(tailor(blobs));

    if (children.length) node.add(...children);

    return node;
  }

  const ears = ([1, -1] as const).map((side) =>
    joint(
      side > 0 ? "ear-left" : "ear-right",
      [side * 0.09, 0.15, -0.04],
      [
        blob("skin", face, [0, 0.2, 0], [0.072, 0.23, 0.04]),
        blob("skin", inner, [0, 0.2, 0.026], [0.042, 0.17, 0.022]),
        blob("fluff", coat, [0, 0.41, -0.01], [0.062, 0.075, 0.045]),
      ],
    ),
  );

  const head = joint(
    "head",
    [0, 0.62, 0.36],
    [
      blob("skin", face, [0, 0, 0], [0.2, 0.185, 0.21]),
      blob("skin", face, [0, -0.055, 0.15], [0.1, 0.078, 0.09]),
      blob("fluff", coat, [0, 0.12, -0.05], [0.19, 0.13, 0.17]),
      blob("fluff", coat, [0.15, -0.06, -0.02], [0.1, 0.12, 0.12]),
      blob("fluff", coat, [-0.15, -0.06, -0.02], [0.1, 0.12, 0.12]),
      blob("bead", nose, [0, -0.022, 0.235], [0.032, 0.022, 0.018]),
      ...[1, -1].flatMap((side) => [
        blob("bead", eye, [side * 0.13, 0.03, 0.16], [0.036, 0.046, 0.03]),
        blob("bead", glint, [side * 0.128, 0.05, 0.184], [0.012, 0.013, 0.01]),
      ]),
    ],
    ...ears,
    joint("mouth", [0, -0.09, 0.22], []),
  );

  const foot = (name: string, at: Triple, radii: Triple) =>
    joint(name, at, [blob("skin", face, [0, 0, radii[2] * 0.35], radii)]);

  const rig = joint(
    "rig",
    [0, 0, 0],
    [],
    joint(
      "body",
      [0, 0.37, -0.06],
      [],
      joint(
        "coat",
        [0, 0, 0],
        [
          blob("fluff", coat, [0, 0, 0], [0.37, 0.35, 0.44]),
          blob("fluff", coat, [0, 0.03, 0.32], [0.25, 0.25, 0.2]),
        ],
      ),
      joint("tail", [0, 0.05, -0.47], [blob("fluff", coat, [0, 0, 0], [0.14, 0.14, 0.12])]),
    ),
    head,
    foot("hind-left", [0.2, 0.055, -0.05], [0.09, 0.06, 0.19]),
    foot("hind-right", [-0.2, 0.055, -0.05], [0.09, 0.06, 0.19]),
    foot("front-left", [0.11, 0.05, 0.3], [0.065, 0.052, 0.1]),
    foot("front-right", [-0.11, 0.05, 0.3], [0.065, 0.052, 0.1]),
  );

  rig.scale.setScalar(size);
  const root = new Group();
  root.add(rig);

  return root;
}

const raised = { y: 0.62, z: 0.36 };
const grazing = { y: 0.25, z: 0.5, pitch: 0.35 };

/** Units covered by one hop, at full size. */
const hopLength = 0.62;

const ease = (value: number) => value * value * (3 - 2 * value);

/** `trim` shows how much of the coat is there; by default the body gets rounder. */
export function createRabbitPuppet(
  object: Object3D,
  random: () => number,
  trim?: (coat: number) => void,
): Puppet {
  const find = (name: string) => object.getObjectByName(name)!;
  const rig = find("rig");
  const size = rig.scale.x;
  const [body, head, tail, coatNode] = [find("body"), find("head"), find("tail"), find("coat")];
  const ears = [find("ear-left"), find("ear-right")];
  const hind = [find("hind-left"), find("hind-right")];
  const front = [find("front-left"), find("front-right")];
  const bodyHeight = body.position.y;
  let time = random() * 100;
  let hop = 0;
  let yaw = 0;

  function pose(animal: Animal, seconds: number) {
    const { activity, gaze } = animal;
    const moving = animal.speed > 0.05 || Math.abs(animal.turning) > 0.2;

    // A hop that has begun is always finished.
    if (moving || hop > 0) {
      const pace = Math.max(animal.speed / (hopLength * size), 1.3);
      hop += seconds * pace;

      if (hop >= 1) hop = moving ? hop % 1 : 0;
    }

    // It sits for a moment between two hops.
    const flight = Math.min(1, hop / 0.72);
    const height = Math.sin(flight * Math.PI) * 0.26;
    const stretch = Math.sin(flight * Math.PI);
    const tilt = Math.cos(flight * Math.PI) * stretch * 0.5;
    const down = ease(Math.min(1, Math.max(0, lowered(animal))));
    const chewing = activity.kind === "chew" || activity.kind === "eat";
    const nibble = chewing && seconds ? Math.sin(time * 19) : 0;
    yaw += (gaze.yaw - yaw) * (seconds ? Math.min(1, seconds * 5) : 1);

    rig.position.y = height * size;
    rig.rotation.x = -tilt;
    const breath = Math.sin(time * 3.1) * 0.008;
    body.position.y = bodyHeight + breath;
    body.scale.set(1 - stretch * 0.05, 1 - stretch * 0.08 + breath, 1 + stretch * 0.14);

    head.position.set(
      0,
      raised.y + (grazing.y - raised.y) * down + breath * 1.5,
      raised.z + (grazing.z - raised.z) * down + stretch * 0.07,
    );
    head.rotation.set(
      grazing.pitch * down + gaze.pitch * (1 - down) + nibble * 0.025,
      yaw * 0.8 * (1 - down),
      Math.sin(time * 0.7) * 0.05 * (1 - down),
    );

    for (const [index, ear] of ears.entries()) {
      const side = index ? -1 : 1;
      const flick = Math.max(0, Math.sin(time * 1.3 + index * 2.1)) ** 24;
      ear.rotation.set(
        -0.18 - stretch * 0.65 - down * 0.35,
        0,
        -side * (0.16 + flick * 0.4 + down * 0.12),
      );
    }

    tail.rotation.y = Math.sin(time * 14) * 0.25 * Math.max(0, Math.sin(time * 0.8)) ** 8;

    for (const foot of hind) {
      foot.position.z = -0.05 - stretch * 0.24;
      foot.rotation.x = stretch * 0.9;
    }

    for (const foot of front) {
      foot.position.z = 0.3 + stretch * 0.16;
      foot.rotation.x = -stretch * 0.5;
    }
  }

  return {
    object,
    build: {
      width: 0.34 * size,
      length: 0.46 * size,
      head: 0.48 * size,
      headWidth: 0.18 * size,
      reach: 0.67 * size,
      speed: 0.62 * Math.sqrt(size),
    },
    groom(coat) {
      if (trim) trim(coat);
      else coatNode.scale.setScalar(0.8 + 0.24 * coat);
    },
    hold(animal) {
      hop = 0;
      pose(animal, 0);
    },
    update(animal, seconds) {
      time += seconds;
      pose(animal, seconds);
    },
  };
}
