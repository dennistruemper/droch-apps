import { pasture } from "./layout.ts";

/**
 * What the animals do: stand, walk, look for grass, eat it. Knows nothing about Three.js;
 * distances are scene units and angles are radians, with heading 0 along +z.
 */

export type Point = { x: number; z: number };

/** The measurements of one animal that matter for where it can go. */
export type Build = {
  /** Half the width of the body. */
  width: number;
  /** Half the length of the body. */
  length: number;
  /** How far ahead of its middle the raised head is. */
  head: number;
  headWidth: number;
  /** How far ahead of its middle the mouth meets the ground. */
  reach: number;
  speed: number;
};

export type Tuft = Point & {
  /** 1 is fully grown. */
  height: number;
  /** Seconds until it starts to grow again. */
  rest: number;
  /** The one animal that comes for this tuft or eats it. */
  guest: Animal | null;
};

type Goal = Point & { tuft: Tuft | null };

export type Activity =
  | { kind: "stand"; left: number }
  | { kind: "turn"; goal: Goal; stuck: number; way: -1 | 0 | 1 }
  | { kind: "walk"; goal: Goal; stuck: number }
  | { kind: "align"; tuft: Tuft; stuck: number }
  | { kind: "lower"; tuft: Tuft; left: number }
  | { kind: "eat"; tuft: Tuft; left: number }
  | { kind: "lift"; left: number }
  | { kind: "chew"; left: number };

export type Animal = Point & {
  build: Build;
  heading: number;
  /** Units per second along the heading. */
  speed: number;
  /** Radians per second. */
  turning: number;
  activity: Activity;
  /** Where it wants to look, relative to the body. */
  gaze: { yaw: number; pitch: number; left: number };
  /** Seconds since its last meal. */
  hunger: number;
};

export const headSeconds = 1.3;

/** Eaten grass keeps this much of its height. */
export const stubble = 0.2;
const appetizing = 0.7;
const biteRate = 0.13;
const growRate = 1 / 40;
const turnRate = 1.15;
const braking = 0.7;
const patience = 1.6;

/** Heads and hindquarters may stick out of the pasture this far, not into the crafts. */
const fence = 0.6;

/** Fleece gives way a little before anybody has to stop. */
const squeeze = 0.12;

/** After this many seconds an animal looks for grass whenever it can. */
const hungry = 40;

/** How far an animal may press into others. A hungry one pushes harder and harder, so
 * nobody stays wedged between neighbours for good. */
const pressure = ({ hunger }: Animal) =>
  squeeze + Math.min(0.3, Math.max(0, hunger - hungry) / 100);

/** The shortest way from one angle to another. */
export function angleBetween(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Moves a value towards another by at most `step`. */
const approach = (value: number, to: number, step: number) => value + clamp(to - value, step);

/** How far the head is down: 0 raised, 1 at the grass. */
export function lowered({ activity }: Animal) {
  switch (activity.kind) {
    case "lower":
      return 1 - activity.left / headSeconds;
    case "eat":
      return 1;
    case "lift":
      return activity.left / headSeconds;
    case "stand":
    case "turn":
    case "walk":
    case "align":
    case "chew":
      return 0;
    default:
      return activity satisfies never;
  }
}

/** Spreads tufts evenly over the pasture without a visible grid. */
export function plantTufts(count: number, random: () => number): Tuft[] {
  const inner = pasture.inner + 1.1;
  const outer = pasture.outer + 0.3;

  return Array.from({ length: count }, (_, index) => {
    const angle = index * 2.39996 + random() * 0.12;
    const radius = Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * ((index + 0.5) / count));

    return {
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      height: 0.75 + random() * 0.25,
      rest: 0,
      guest: null,
    };
  });
}

type Circle = Point & { radius: number };

/** The ground an animal covers: hindquarters, chest and head. */
export function footprint(animal: Animal, at: Point = animal, heading = animal.heading): Circle[] {
  const { build } = animal;
  const down = lowered(animal);
  const x = Math.sin(heading);
  const z = Math.cos(heading);
  const middle = build.length - build.width;

  return [
    [-middle, build.width],
    [middle, build.width],
    [build.head + (build.reach - build.head) * down, build.headWidth],
  ].map(([along, radius]) => ({ x: at.x + x * along!, z: at.z + z * along!, radius: radius! }));
}

/** How deep two animals stand inside each other; 0 when they are clear. */
export function overlap(a: Circle[], b: Circle[]) {
  let depth = 0;

  for (const one of a)
    for (const other of b)
      depth += Math.max(
        0,
        one.radius + other.radius - Math.hypot(one.x - other.x, one.z - other.z),
      );

  return depth;
}

/** Heads for a point, but around the yarn ball instead of through it. */
export function course(from: Point, to: Point, clear: number) {
  const direct = Math.atan2(to.x - from.x, to.z - from.z);
  const distance = Math.hypot(from.x, from.z);
  const toBall = Math.atan2(-from.x, -from.z);
  const away = angleBetween(toBall, direct);
  const edge = Math.asin(Math.min(1, clear / distance));
  // The ball is only in the way when the goal lies behind it.
  const behind = Math.hypot(to.x - from.x, to.z - from.z) > distance * Math.cos(edge);

  if (!behind || Math.abs(away) >= edge) return direct;

  return toBall + (away < 0 ? -edge : edge);
}

export type Herd = {
  readonly animals: readonly Animal[];
  readonly tufts: readonly Tuft[];
  /** Puts an animal on a free place; some arrive with their head in the grass. */
  add(build: Build): Animal;
  remove(animal: Animal): void;
  /** Changes the measurements, as another animal style has other bodies. */
  refit(animal: Animal, build: Build): void;
  /** Ends every walk, for people who prefer no movement. */
  settle(): void;
  step(seconds: number): void;
};

export function createHerd(tuftCount: number, random: () => number): Herd {
  const animals: Animal[] = [];
  const tufts = plantTufts(tuftCount, random);
  const between = (from: number, to: number) => from + random() * (to - from);

  /** How badly an animal would stand at a place: in others, the yarn ball or the buildings. */
  function trouble(animal: Animal, at: Point, heading: number, self = animal) {
    const ground = footprint(animal, at, heading);
    let depth = Math.max(0, Math.hypot(at.x, at.z) - pasture.outer);

    for (const { x, z, radius } of ground) {
      const distance = Math.hypot(x, z);
      depth += Math.max(0, pasture.inner + radius - distance);
      depth += Math.max(0, distance + radius - pasture.outer - fence);
    }

    for (const other of animals) {
      if (other === self || Math.hypot(other.x - at.x, other.z - at.z) > 4.5) continue;
      depth += overlap(ground, footprint(other));
    }

    return depth;
  }

  function randomPlace(animal: Animal): Point {
    const inner = pasture.inner + animal.build.length + 0.2;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(between(inner ** 2, (pasture.outer - 0.3) ** 2));

    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  function stand(animal: Animal, left: number) {
    animal.activity = { kind: "stand", left };
    animal.gaze.left = 0;
  }

  function release({ activity }: Animal) {
    if ("goal" in activity && activity.goal.tuft) activity.goal.tuft.guest = null;

    if ("tuft" in activity) activity.tuft.guest = null;
  }

  /** One of the best few tufts: near, without much turning, and with room to stand. */
  function chooseTuft(animal: Animal) {
    const { build } = animal;

    const good = tufts
      .map((tuft) => {
        const distance = Math.hypot(tuft.x - animal.x, tuft.z - animal.z);
        const heading = Math.atan2(tuft.x - animal.x, tuft.z - animal.z);
        const effort = distance + Math.abs(angleBetween(animal.heading, heading)) * 1.5;

        return { tuft, distance, heading, effort };
      })
      .filter(({ tuft, distance, heading }) => {
        if (tuft.guest || tuft.height < appetizing || distance < build.reach + 0.1) return false;

        const spot = {
          x: tuft.x - Math.sin(heading) * build.reach,
          z: tuft.z - Math.cos(heading) * build.reach,
        };

        return trouble(animal, spot, heading) <= pressure(animal);
      })
      .toSorted((a, b) => a.effort - b.effort);

    return good[Math.floor(random() * Math.min(3, good.length))]?.tuft;
  }

  /** Walks to one of a few places, preferring free ones that need little turning. */
  function wander(animal: Animal) {
    const places = Array.from({ length: 5 }, () => {
      const place = randomPlace(animal);
      const heading = Math.atan2(place.x - animal.x, place.z - animal.z);

      const effort =
        Math.abs(angleBetween(animal.heading, heading)) + trouble(animal, place, heading) * 6;

      return { place, effort };
    });

    const { place } = places.toSorted((a, b) => a.effort - b.effort)[0]!;
    animal.activity = { kind: "turn", goal: { ...place, tuft: null }, stuck: 0, way: 0 };
  }

  /** Idle animals make room for one that wants to pass. */
  function askForRoom(animal: Animal) {
    const ground = footprint(animal).map((circle) => ({ ...circle, radius: circle.radius + 0.15 }));

    for (const other of animals) {
      if (other === animal || !["stand", "chew"].includes(other.activity.kind)) continue;

      if (overlap(ground, footprint(other)) > 0) wander(other);
    }
  }

  function decide(animal: Animal) {
    const mood = random();
    const starving = animal.hunger > hungry;
    const tuft = mood < 0.5 || starving ? chooseTuft(animal) : undefined;

    if (tuft) {
      tuft.guest = animal;
      const goal = { x: tuft.x, z: tuft.z, tuft };
      animal.activity = { kind: "turn", goal, stuck: 0, way: 0 };
    } else if (mood < 0.85 || starving) {
      // Nothing to eat within reach, so a hungry animal looks elsewhere.
      wander(animal);
    } else stand(animal, between(2, 6));
  }

  function giveUp(animal: Animal) {
    release(animal);
    stand(animal, between(0.4, 2));
  }

  function look(animal: Animal, seconds: number) {
    const { gaze, activity } = animal;

    if (activity.kind === "stand" || activity.kind === "chew") {
      gaze.left -= seconds;

      if (gaze.left > 0) return;
      const calm = activity.kind === "chew" ? 0.4 : 1;
      gaze.yaw = random() < 0.3 ? 0 : between(-1, 1) * calm;
      gaze.pitch = between(-0.12, 0.2);
      gaze.left = between(1.1, 3.2);
    } else {
      // Look where it is going; the head leads the turn.
      gaze.yaw = clamp(animal.turning * 0.45, 0.5);
      gaze.pitch = 0;
      gaze.left = 0;
    }
  }

  /** Moves unless that would push it into something. Returns whether it got anywhere. */
  function move(animal: Animal, seconds: number) {
    const heading = animal.heading + animal.turning * seconds;

    const at = {
      x: animal.x + Math.sin(heading) * animal.speed * seconds,
      z: animal.z + Math.cos(heading) * animal.speed * seconds,
    };

    const now = Math.max(pressure(animal), trouble(animal, animal, animal.heading));

    // Animals that already touch may still walk apart.
    if (trouble(animal, at, heading) <= now) {
      animal.x = at.x;
      animal.z = at.z;
      animal.heading = heading;

      return true;
    }

    animal.speed = 0;

    if (trouble(animal, animal, heading) <= now) animal.heading = heading;
    else animal.turning = 0;

    return false;
  }

  function turnTo(animal: Animal, heading: number, seconds: number, way: -1 | 0 | 1 = 0) {
    const direct = angleBetween(animal.heading, heading);
    const left = way * direct < 0 ? direct + way * Math.PI * 2 : direct;
    animal.turning = approach(animal.turning, clamp(left * 3, turnRate), seconds * 4);

    return Math.abs(direct);
  }

  /** Bends a course around animals that stand in the way. */
  function around(animal: Animal, heading: number) {
    let bend = 0;
    let room = 1;

    for (const other of animals) {
      if (other === animal) continue;
      const x = other.x - animal.x;
      const z = other.z - animal.z;
      const ahead = x * Math.sin(heading) + z * Math.cos(heading);
      const aside = x * Math.cos(heading) - z * Math.sin(heading);
      const needed = animal.build.width + other.build.length + 0.15;

      if (ahead < 0 || ahead > 3 || Math.abs(aside) > needed) continue;
      const urgency = 1 - ahead / 3;
      bend -= (aside < 0 ? -1 : 1) * urgency * 1.5 * (1 - (Math.abs(aside) / needed) * 0.5);
      room = Math.min(room, Math.max(0.45, ahead / 2));
    }

    return { heading: heading + clamp(bend, 1.2), room };
  }

  /** Animals that touch part slowly. Those with their head down keep their place. */
  function part(seconds: number) {
    const loose = ({ activity }: Animal) =>
      ["stand", "chew", "turn", "walk"].includes(activity.kind);

    for (const [index, a] of animals.entries())
      for (const b of animals.slice(index + 1)) {
        const x = b.x - a.x;
        const z = b.z - a.z;
        const distance = Math.hypot(x, z);

        if (distance > 4.5 || distance === 0) continue;
        const depth = overlap(footprint(a), footprint(b));

        if (depth <= squeeze / 2) continue;
        const step = Math.min(depth, 0.25 * seconds) / distance;

        for (const [animal, way] of [
          [a, -step],
          [b, step],
        ] as const) {
          if (!loose(animal)) continue;
          const at = { x: animal.x + x * way, z: animal.z + z * way };

          // Never out of the pasture, nor from one neighbour into the next.
          if (trouble(animal, at, animal.heading) < trouble(animal, animal, animal.heading))
            Object.assign(animal, at);
        }
      }
  }

  function act(animal: Animal, seconds: number) {
    const { activity, build } = animal;

    switch (activity.kind) {
      case "stand":
      case "chew":
        activity.left -= seconds;

        if (activity.left <= 0) decide(animal);

        return;
      case "turn": {
        const heading = course(animal, activity.goal, pasture.inner + build.length);
        const left = turnTo(animal, heading, seconds, activity.way);

        if (!move(animal, seconds)) {
          if (activity.stuck === 0) askForRoom(animal);
          activity.stuck += seconds;

          // Blocked on one side, it tries the long way round.
          if (activity.way === 0 && activity.stuck > patience / 3)
            activity.way = angleBetween(animal.heading, heading) > 0 ? -1 : 1;
        }

        if (activity.stuck > patience) giveUp(animal);
        else if (left < 0.3) animal.activity = { kind: "walk", goal: activity.goal, stuck: 0 };

        return;
      }

      case "walk": {
        const { goal } = activity;

        const left =
          Math.hypot(goal.x - animal.x, goal.z - animal.z) - (goal.tuft ? build.reach : 0);

        if (left < 0.02) {
          animal.speed = 0;
          animal.turning = 0;

          if (goal.tuft) animal.activity = { kind: "align", tuft: goal.tuft, stuck: 0 };
          else stand(animal, between(1.5, 6));

          return;
        }

        const straight = course(animal, goal, pasture.inner + build.length);
        const way = left > 0.6 ? around(animal, straight) : { heading: straight, room: 1 };
        const off = turnTo(animal, way.heading, seconds);

        const wanted = Math.min(
          build.speed * way.room * Math.max(0.15, Math.cos(Math.min(off, 1.5))),
          Math.sqrt(2 * braking * left) + 0.04,
        );

        animal.speed = approach(animal.speed, wanted, seconds * braking);
        // Crowded animals lose patience slowly even while they inch along.
        const free = move(animal, seconds) && way.room > 0.5;

        if (!free && activity.stuck === 0) askForRoom(animal);
        activity.stuck = Math.max(0, activity.stuck + (free ? -seconds : seconds * 0.7));

        if (activity.stuck > patience) giveUp(animal);

        return;
      }

      case "align": {
        const { tuft } = activity;
        const left = turnTo(animal, Math.atan2(tuft.x - animal.x, tuft.z - animal.z), seconds);
        activity.stuck = move(animal, seconds) ? 0 : activity.stuck + seconds;

        if (activity.stuck > patience) giveUp(animal);
        else if (left < 0.02) {
          const lowering: Activity = { kind: "lower", tuft, left: 0 };
          const room = trouble({ ...animal, activity: lowering }, animal, animal.heading, animal);

          // Somebody may have come to stand there in the meantime.
          if (room > pressure(animal) * 1.5) giveUp(animal);
          else animal.activity = { ...lowering, left: headSeconds };
        }

        return;
      }

      case "lower":
        activity.left -= seconds;

        if (activity.left <= 0)
          animal.activity = { kind: "eat", tuft: activity.tuft, left: between(4, 8) };

        return;
      case "eat": {
        const { tuft } = activity;
        activity.left -= seconds;
        animal.hunger = 0;
        tuft.height = Math.max(stubble, tuft.height - seconds * biteRate);

        if (activity.left > 0 && tuft.height > stubble) return;
        tuft.guest = null;
        tuft.rest = between(8, 20);
        animal.activity = { kind: "lift", left: headSeconds };

        return;
      }

      case "lift":
        activity.left -= seconds;

        if (activity.left <= 0) animal.activity = { kind: "chew", left: between(2.5, 6) };

        return;
      default:
        activity satisfies never;
    }
  }

  return {
    animals,
    tufts,
    add(build) {
      const animal: Animal = {
        x: 0,
        z: 0,
        build,
        heading: 0,
        speed: 0,
        turning: 0,
        activity: { kind: "stand", left: between(0, 5) },
        gaze: { yaw: 0, pitch: 0, left: 0 },
        hunger: between(0, hungry),
      };

      const free = tufts.filter((tuft) => !tuft.guest && tuft.height >= appetizing);

      const tuft =
        random() < 0.35 && free.length ? free[Math.floor(random() * free.length)] : undefined;

      if (tuft) animal.activity = { kind: "eat", tuft, left: between(1, 8) };
      let best = Infinity;

      // A crowded pasture may have no free place; then the least crowded one wins.
      for (let attempt = 0; attempt < 60 && best > 0; attempt++) {
        const heading = random() * Math.PI * 2;

        const at = tuft
          ? {
              x: tuft.x - Math.sin(heading) * build.reach,
              z: tuft.z - Math.cos(heading) * build.reach,
            }
          : randomPlace(animal);

        const depth = trouble(animal, at, heading);

        if (depth >= best) continue;
        best = depth;
        Object.assign(animal, at, { heading });
      }

      if (tuft && best === 0) {
        tuft.guest = animal;
        tuft.height = between(0.45, 0.85);
      } else if (tuft) stand(animal, between(0, 5));

      look(animal, 0);
      animals.push(animal);

      return animal;
    },
    remove(animal) {
      release(animal);
      animals.splice(animals.indexOf(animal), 1);
    },
    refit(animal, build) {
      animal.build = build;
      const { activity } = animal;

      if (activity.kind === "align") giveUp(animal);

      if (activity.kind !== "lower" && activity.kind !== "eat") return;

      // The mouth stays at the tuft, so a longer neck means standing further away.
      const { tuft } = activity;

      const at = {
        x: tuft.x - Math.sin(animal.heading) * build.reach,
        z: tuft.z - Math.cos(animal.heading) * build.reach,
      };

      if (trouble(animal, at, animal.heading) > squeeze * 2) giveUp(animal);
      else Object.assign(animal, at);
    },
    settle() {
      for (const animal of animals) {
        animal.speed = 0;
        animal.turning = 0;

        if (["turn", "walk", "align"].includes(animal.activity.kind)) giveUp(animal);
      }
    },
    step(seconds) {
      for (const tuft of tufts) {
        if (tuft.guest) continue;

        if (tuft.rest > 0) tuft.rest -= seconds;
        else tuft.height = Math.min(1, tuft.height + seconds * growRate);
      }

      for (const animal of animals) {
        animal.hunger += seconds;
        act(animal, seconds);
        look(animal, seconds);

        if (!["turn", "walk", "align"].includes(animal.activity.kind)) {
          animal.speed = 0;
          animal.turning = 0;
        }
      }

      part(seconds);
    },
  };
}
