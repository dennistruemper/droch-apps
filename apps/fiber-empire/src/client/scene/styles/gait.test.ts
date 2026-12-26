import { expect, test } from "vitest";
import { beats, bendLeg, createGait, reachDown, type Motion } from "./gait.ts";

const homes = {
  "hind-left": { x: 0.2, z: -0.36 },
  "front-left": { x: 0.2, z: 0.33 },
  "hind-right": { x: -0.2, z: -0.36 },
  "front-right": { x: -0.2, z: 0.33 },
};

test("feet on the ground never slide, and enough of them carry the animal", () => {
  const motion: Motion = { x: 0, z: 0, heading: 0.4, speed: 0, turning: 0 };
  const gait = createGait(homes, 0.62, motion);
  const steps: string[] = [];
  let slide = 0;
  let stretch = 0;

  // Stand, turn, set off, walk a curve, stop.
  for (let frame = 0; frame < 60 * 16; frame++) {
    const time = frame / 60;
    motion.turning = time > 1 && time < 3 ? 1.1 : time > 8 && time < 11 ? -0.4 : 0;
    motion.speed = Math.max(0, Math.min(0.52, (time - 3) * 0.7, (13 - time) * 0.7));
    motion.heading += motion.turning / 60;
    motion.x += (Math.sin(motion.heading) * motion.speed) / 60;
    motion.z += (Math.cos(motion.heading) * motion.speed) / 60;
    const before = beats.map((leg) => ({ ...gait.feet[leg] }));
    gait.step(1 / 60, motion);

    for (const [index, leg] of beats.entries()) {
      const foot = gait.feet[leg];
      const last = before[index]!;
      const down = last.step === null && foot.step === null;
      slide = Math.max(slide, down ? Math.hypot(foot.x - last.x, foot.z - last.z) + foot.lift : 0);

      if (last.step === null && foot.step !== null && time > 5 && time < 8) steps.push(leg);
      const { x, z } = homes[leg];
      const sin = Math.sin(motion.heading);
      const cos = Math.cos(motion.heading);
      stretch = Math.max(
        stretch,
        Math.hypot(foot.x - motion.x - x * cos - z * sin, foot.z - motion.z + x * sin - z * cos),
      );
    }

    expect(beats.filter((leg) => gait.feet[leg].step === null).length).toBeGreaterThanOrEqual(2);
  }

  expect(slide).toBe(0);
  // Within what the legs can stretch to.
  expect(stretch).toBeLessThan(0.38);

  // One foot after the other, always in the same order.
  expect(steps.length).toBeGreaterThan(8);

  for (const [index, leg] of steps.slice(1).entries())
    expect(leg).toBe(beats[(beats.indexOf(beats.find((beat) => beat === steps[index])!) + 1) % 4]);

  // In the end it stands square again.
  for (const leg of beats) expect(gait.feet[leg]).toMatchObject({ lift: 0, step: null });
});

test("a bent leg ends at its foot, with the knee on the right side", () => {
  for (const knee of [1, -1] as const)
    for (const to of [
      { x: 0, y: -0.6, z: 0 },
      { x: 0.05, y: -0.55, z: 0.2 },
      { x: -0.04, y: -0.58, z: -0.22 },
    ]) {
      const { roll, upper, lower } = bendLeg(0.33, 0.34, to, knee);
      const down = 0.33 * Math.cos(upper) + 0.34 * Math.cos(upper + lower);
      const ahead = -0.33 * Math.sin(upper) - 0.34 * Math.sin(upper + lower);
      expect(Math.sin(roll) * down).toBeCloseTo(to.x);
      expect(-Math.cos(roll) * down).toBeCloseTo(to.y);
      expect(ahead).toBeCloseTo(to.z);
      const kneeAhead = -0.33 * Math.sin(upper) - (ahead * 0.33) / 0.67;
      expect(Math.sign(kneeAhead)).toBe(knee);
    }
});

test("the neck brings the mouth to the grass", () => {
  const neck = {
    base: { y: 0.93, z: 0.4 },
    lower: 0.29,
    upper: 0.27,
    mouth: { y: -0.12, z: 0.45 },
  };

  for (const height of [0.07, 0.16])
    expect(reachDown(neck, height, 1.05).mouth.y).toBeCloseTo(height, 3);
});
