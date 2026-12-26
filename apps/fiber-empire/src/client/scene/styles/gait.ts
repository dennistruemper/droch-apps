import type { Point } from "../herd.ts";

/** Legs and necks as plain geometry: where the feet go and how the joints bend. */

/** Left hind, left front, right hind, right front: a walking animal's four beats. */
export const beats = ["hind-left", "front-left", "hind-right", "front-right"] as const;

export type Leg = (typeof beats)[number];

/** The share of a stride each foot stays on the ground. */
const planted = 0.7;
const settleSeconds = 0.34;

export type Motion = Point & { heading: number; speed: number; turning: number };

export type Foot = Point & {
  /** 0 on the ground, 1 at the top of a step. */
  lift: number;
  /** Progress of the step it is taking; null while the foot carries weight. */
  step: number | null;
  from: Point;
};

export type Gait = {
  readonly feet: Record<Leg, Foot>;
  /** Position in the stride, 0 to 1. */
  readonly phase: number;
  /** 0 at rest, 1 in full walk. */
  readonly pace: number;
  step(seconds: number, motion: Motion): void;
  /** Puts every foot straight below its hip. */
  stand(motion: Motion): void;
};

/** Smooth start and end. */
export const ease = (value: number) => value * value * (3 - 2 * value);

/**
 * Feet stay exactly where they were put until their turn to step, so they never slide,
 * whatever the body does. `homes` are the resting places relative to the animal.
 */
export function createGait(homes: Record<Leg, Point>, stride: number, start: Motion): Gait {
  let phase = 0;
  let pace = 0;
  let walking = false;

  const swing = Math.max(...beats.map((leg) => Math.hypot(homes[leg].x, homes[leg].z)));

  /** The resting place of a foot after moving on for a while. */
  function home(leg: Leg, { x, z, heading, speed, turning }: Motion, later = 0): Point {
    const at = homes[leg];
    const middle = heading + (turning * later) / 2;
    const facing = heading + turning * later;

    return {
      x: x + Math.sin(middle) * speed * later + at.x * Math.cos(facing) + at.z * Math.sin(facing),
      z: z + Math.cos(middle) * speed * later - at.x * Math.sin(facing) + at.z * Math.cos(facing),
    };
  }

  const placed = (leg: Leg): Foot => {
    const at = home(leg, start);

    return { ...at, lift: 0, step: null, from: at };
  };

  const feet: Record<Leg, Foot> = {
    "hind-left": placed("hind-left"),
    "front-left": placed("front-left"),
    "hind-right": placed("hind-right"),
    "front-right": placed("front-right"),
  };

  const offBy = (leg: Leg, motion: Motion) => {
    const at = home(leg, motion);

    return Math.hypot(feet[leg].x - at.x, feet[leg].z - at.z);
  };

  function swingTo(foot: Foot, progress: number, to: Point) {
    const share = ease(Math.min(1, progress));
    foot.x = foot.from.x + (to.x - foot.from.x) * share;
    foot.z = foot.from.z + (to.z - foot.from.z) * share;
    foot.lift = progress < 1 ? Math.sin(Math.PI * progress) : 0;
    foot.step = progress < 1 ? progress : null;
  }

  function begin(foot: Foot) {
    foot.step = 0;
    foot.from = { x: foot.x, z: foot.z };
  }

  return {
    feet,
    get phase() {
      return phase;
    },
    get pace() {
      return pace;
    },
    step(seconds, motion) {
      const travel = motion.speed + Math.abs(motion.turning) * swing;
      const moving = travel > 0.03;
      const full = Math.min(1, travel / (stride * 0.6));
      pace += (full - pace) * Math.min(1, seconds * 5);

      if (!moving) {
        walking = false;
        let busy = false;

        for (const leg of beats) {
          const foot = feet[leg];

          if (foot.step === null) continue;
          busy = true;
          swingTo(foot, foot.step + seconds / settleSeconds, home(leg, motion));
        }

        if (busy) return;
        const worst = beats.toSorted((a, b) => offBy(b, motion) - offBy(a, motion))[0]!;

        if (offBy(worst, motion) > 0.03) begin(feet[worst]);

        return;
      }

      if (!walking) {
        // Set off with the foot that lags most, so nobody has to catch up.
        walking = true;
        const first = beats.toSorted((a, b) => offBy(b, motion) - offBy(a, motion))[0]!;
        phase = (planted - 0.001 + beats.indexOf(first) * 0.25) % 1;
      }

      // Step faster when a foot is left behind, as after setting off.
      const behind = Math.max(
        0,
        ...beats.filter((leg) => feet[leg].step === null).map((leg) => offBy(leg, motion)),
      );

      const hurry = Math.min(2.2, Math.max(1, behind / (stride * planted * 0.52)));
      const rate = Math.max(0.5, travel / stride) * hurry;
      const before = phase;
      phase += seconds * rate;

      for (const [beat, leg] of beats.entries()) {
        const foot = feet[leg];
        const offset = 1 - beat * 0.25;
        const last = (before + offset) % 1;
        const now = (phase + offset) % 1;

        if (foot.step === null) {
          if (last < planted && (now >= planted || now < last)) begin(foot);
          else continue;
        }

        // It lands ahead of the hip, so the body passes over it halfway through.
        const swinging = (1 - planted) / rate;
        const progress = foot.step! + seconds / swinging;
        const later = Math.max(0, 1 - progress) * swinging + (planted / rate) * 0.5;
        swingTo(foot, progress, home(leg, motion, later));
      }

      phase %= 1;
    },
    stand(motion) {
      walking = false;
      pace = 0;

      for (const leg of beats) {
        const at = home(leg, motion);
        Object.assign(feet[leg], at, { lift: 0, step: null, from: at });
      }
    },
  };
}

/**
 * Bends a two-part leg that hangs from its hip so that it ends at `to`, given relative to
 * the hip. `knee` is 1 for a joint that points forward and -1 for one that points back.
 * Angles turn around x (`upper`, `lower`) and z (`roll`).
 */
export function bendLeg(
  upperLength: number,
  lowerLength: number,
  to: { x: number; y: number; z: number },
  knee: 1 | -1,
) {
  const roll = Math.atan2(to.x, -to.y);
  const down = Math.hypot(to.x, to.y);
  const longest = (upperLength + lowerLength) * 0.9995;
  const length = Math.min(longest, Math.max(0.05, Math.hypot(down, to.z)));

  const corner = (near: number, far: number) =>
    Math.acos(
      Math.max(-1, Math.min(1, (near ** 2 + length ** 2 - far ** 2) / (2 * near * length))),
    );

  const swing = Math.atan2(to.z, down);
  const upper = -(swing + knee * corner(upperLength, lowerLength));
  const lower = knee * (corner(upperLength, lowerLength) + corner(lowerLength, upperLength));

  return { roll, upper, lower };
}

export type Neck = {
  /** Where the neck leaves the body: height above ground and distance ahead. */
  base: { y: number; z: number };
  lower: number;
  upper: number;
  /** The mouth relative to the head joint. */
  mouth: { y: number; z: number };
};

/** Pitches the neck down until the mouth is at `height`. Positive angles point down. */
export function reachDown({ base, lower, upper, mouth }: Neck, height: number, headPitch: number) {
  const curve = 0.35;

  const at = (pitch: number) => ({
    y:
      base.y -
      Math.sin(pitch) * lower -
      Math.sin(pitch + curve) * upper +
      mouth.y * Math.cos(headPitch) -
      mouth.z * Math.sin(headPitch),
    z:
      base.z +
      Math.cos(pitch) * lower +
      Math.cos(pitch + curve) * upper +
      mouth.y * Math.sin(headPitch) +
      mouth.z * Math.cos(headPitch),
  });

  let high = -0.6;
  let low = 1.3;

  for (let round = 0; round < 30; round++) {
    const middle = (high + low) / 2;

    if (at(middle).y > height) high = middle;
    else low = middle;
  }

  return { lower: low, upper: low + curve, head: headPitch, mouth: at(low) };
}
