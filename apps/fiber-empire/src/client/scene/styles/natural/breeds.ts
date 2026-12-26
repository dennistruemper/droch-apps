import type { Proportions } from "./anatomy.ts";

/** Every kind of sheep and alpaca on the farm. */

export type Coat = {
  wool: string;
  /** Neck, when it differs from the body. */
  neck?: string;
  cap?: string;
  face: string;
  muzzle?: string;
  legs: string;
  ears?: string;
  hooves?: string;
};

export type Breed = {
  species: "sheep" | "alpaca";
  /** 1 is a grown animal. */
  size?: number;
  build?: Partial<Proportions>;
  coat: Coat;
  horns?: boolean;
  /** Upright horns and a beard, on the frame of a slim sheep. */
  goat?: boolean;
  scarf?: readonly [string, string];
  /** A striped blanket on the back. */
  blanket?: readonly string[];
};

const wool = "#f3e6cf";
const snow = "#faf5ea";
const rosy = "#ecc9aa";
const dark = "#43342b";
const cocoa = "#8a6047";
const cocoaDark = "#5d4030";

export const flock: readonly Breed[] = [
  {
    species: "sheep",
    build: { cap: 1 },
    coat: { wool, cap: "#efd8b0", face: rosy, muzzle: "#dba38d", legs: "#5a4638" },
  },
  {
    species: "sheep",
    build: { girth: 0.96 },
    coat: { wool: snow, face: "#3d3330", legs: "#3d3330", ears: "#352c29" },
  },
  {
    species: "sheep",
    size: 1.13,
    build: { shaggy: true, head: 1.04 },
    coat: { wool: "#dcc296", face: "#e2bf9f", muzzle: "#cf9c82", legs: "#75563f" },
    horns: true,
  },
  {
    species: "sheep",
    build: { cap: 1 },
    coat: { wool: cocoa, cap: cocoaDark, face: "#543b2e", muzzle: "#7a5a49", legs: dark },
  },
  {
    species: "sheep",
    size: 0.64,
    build: { cap: 0.8, girth: 0.8, leg: 1.22, head: 1.24 },
    coat: { wool: snow, cap: snow, face: "#f5d8c2", muzzle: "#ebb3a4", legs: "#efc9b1" },
  },
  {
    species: "sheep",
    build: { cap: 1 },
    coat: { wool, cap: wool, face: "#4b3d37", muzzle: "#5e4d46", legs: "#4b3d37" },
  },
  {
    species: "sheep",
    build: { cap: 1.05, girth: 1.12, shaggy: true },
    coat: { wool: "#c6c0bd", cap: "#a39c9a", face: "#e6c8b2", muzzle: "#d2a393", legs: "#5a4a42" },
    scarf: ["#c94f4c", "#f2e3c8"],
  },
];

export const herd: readonly Breed[] = [
  {
    species: "alpaca",
    build: { cap: 1.05 },
    coat: { wool: "#d39f6b", cap: "#ecca9c", face: "#dfb182", muzzle: "#f0d9b8", legs: "#d39f6b" },
    scarf: ["#d9799f", "#fbe9ee"],
  },
  {
    species: "alpaca",
    build: { cap: 1.35, shaggy: true },
    coat: { wool: snow, cap: snow, face: "#f2e2cb", muzzle: "#e6c9ab", legs: "#f0e6d6" },
  },
  {
    species: "alpaca",
    build: { cap: 1.25 },
    coat: { wool: "#694735", cap: "#59392a", face: "#6b4a39", muzzle: "#9a765f", legs: cocoaDark },
  },
  {
    species: "alpaca",
    build: { cap: 1.05 },
    coat: {
      wool: cocoa,
      neck: "#f4e8d3",
      cap: cocoa,
      face: "#f3e4cd",
      muzzle: "#e0bfa3",
      legs: "#e9dac4",
    },
    blanket: ["#c4504d", "#f0c766", "#4f8f8b", "#f0c766"],
  },
  {
    species: "alpaca",
    build: { cap: 1.25 },
    coat: { wool: "#a59e9d", cap: "#cdc7c3", face: "#b8b1ae", muzzle: "#dfdad5", legs: "#a59e9d" },
    scarf: ["#e9b949", "#fff3d2"],
  },
  {
    species: "alpaca",
    size: 0.62,
    build: { cap: 1.1, head: 1.22, girth: 0.86, leg: 1.1 },
    coat: { wool: "#e5cda2", cap: "#fbf3e2", face: "#f0ddbb", muzzle: "#fbf0dc", legs: "#e5cda2" },
  },
];

const slim = { girth: 0.84, leg: 1.12, shaggy: true };

export const trip: readonly Breed[] = [
  {
    species: "sheep",
    goat: true,
    build: slim,
    coat: { wool: snow, face: "#f3e6d8", muzzle: "#e3b9a6", legs: "#e9dccb" },
  },
  {
    species: "sheep",
    goat: true,
    build: slim,
    coat: { wool: "#b9b3b0", face: "#8f8885", muzzle: "#cfc8c3", legs: "#4a4240" },
  },
  {
    species: "sheep",
    goat: true,
    size: 1.05,
    build: slim,
    coat: { wool: "#7d5440", face: cocoaDark, muzzle: "#cdb39c", legs: dark },
  },
  {
    species: "sheep",
    goat: true,
    size: 0.68,
    build: { girth: 0.76, leg: 1.22, head: 1.2 },
    coat: { wool: "#e2c79a", face: "#ecd3b1", muzzle: "#f5e4cf", legs: "#dcc09a" },
  },
];
