import type { Object3D } from "three";
import { ball, fleece, solid, type Paint } from "../../shapes.ts";
import { buildRabbit, type Blob, type Palette } from "../rabbit.ts";

const base = { inner: "blush", eye: "ink", nose: "blush", glint: "snow" } as const;

const looks: readonly Palette<Paint>[] = [
  { ...base, coat: "snow", face: "cream" },
  { ...base, coat: "ashLight", face: "ash" },
  { ...base, coat: "oat", face: "alpaca" },
  { ...base, coat: "cocoa", face: "cocoaDark", size: 0.85 },
];

const fold = (blobs: Blob<Paint>[]): Object3D =>
  solid(
    blobs.flatMap(({ kind, tint, at, size }, index) => {
      if (kind !== "fluff") return [ball(tint, size, at)];
      const wide = Math.max(...size);

      return fleece(tint, {
        at,
        size,
        clumps: wide > 0.3 ? 64 : 14,
        clump: wide > 0.3 ? 0.11 : wide * 0.5,
        locks: 1.5,
        seed: index + 2,
      });
    }),
  );

export const rabbits = looks.map((look) => () => buildRabbit(look, fold));
