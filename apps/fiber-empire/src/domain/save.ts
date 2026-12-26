import * as v from "valibot";
import { achievements, upgrades } from "./catalog.ts";

const amount = v.pipe(v.number(), v.finite(), v.minValue(0));
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const knownIds = (items: readonly { id: string }[]) =>
  v.pipe(
    v.array(v.string()),
    v.check((ids) => new Set(ids).size === ids.length, "Duplicate ID"),
    v.everyItem((id) => items.some((item) => item.id === id), "Unknown ID"),
  );

export const savedSchema = v.object({
  version: v.literal(1),
  game: v.object({
    fiber: amount,
    stitches: amount,
    producers: v.object({
      sheep: count,
      alpaca: count,
      "spinning-wheel": count,
      "yarn-shop": count,
      "fiber-farm": count,
      "fiber-mill": count,
    }),
    projects: v.object({
      "granny-square": count,
      scarf: count,
      beanie: count,
      sweater: count,
      blanket: count,
      tapestry: count,
    }),
    upgrades: knownIds(upgrades),
    achievements: knownIds(achievements),
    totalFiber: amount,
    totalStitches: amount,
    clicks: count,
  }),
});
