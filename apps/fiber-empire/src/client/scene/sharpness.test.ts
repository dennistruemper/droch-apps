import { expect, test } from "vitest";
import { createSharpness } from "./sharpness.ts";

const after = (start: number, frames: number[]) => {
  const next = createSharpness(start);

  return frames.reduce((_, milliseconds) => next(milliseconds), start);
};

const many = (milliseconds: number) => Array.from({ length: 100 }, () => milliseconds);

test("only a farm that stays slow gets fewer pixels, and never too few", () => {
  expect(after(2, many(100).slice(0, 12))).toBe(1);
  expect(after(2, many(100))).toBe(0.5);
  expect(after(2, many(17))).toBe(2);
  expect(after(0.4, many(100))).toBe(0.4);
});

test("a few long frames, as after a hidden tab or while loading, change nothing", () => {
  expect(after(2, [5000, 400, 300, ...many(17), 60_000, ...many(17)])).toBe(2);
});
