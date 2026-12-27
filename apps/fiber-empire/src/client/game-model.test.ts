import { expect, test } from "vitest";
import { newFarm, readOn, type Farm } from "../domain/index.ts";
import { whileAway } from "./feedback.ts";
import {
  init,
  noticeDuration,
  saveInterval,
  update,
  type Message,
  type Model,
} from "./game-model.ts";

const load = (farm: Farm, savedAt: number | null = null): Message => ({
  kind: "loaded",
  farm,
  savedAt,
  chosenStyle: null,
  gatherButton: null,
  warning: null,
  now: 1_000_000,
});

const now = 1_000_000;
const start = (farm = newFarm()) => update(init("en").model, load(farm)).model;

function playing(model: Model) {
  if (model.screen.kind !== "playing") throw new Error("Expected a running game");

  return model.screen;
}

const texts = (model: Model) => playing(model).notices.map(({ text }) => text.en);

const run = (model: Model, ...messages: Message[]) =>
  messages.reduce((current, message) => update(current, message).model, model);

const shorn = () => {
  const farm = readOn(newFarm());

  return { ...farm, animals: farm.animals.map((animal) => ({ ...animal, coat: 0 })) };
};

/** A farm at the inn letters with room to buy animals. */
const wealthy = (): Farm => ({ ...readOn(newFarm()), step: "neighbours", buttons: 10_000 });

test("nothing plays or saves before the saved game is loaded", () => {
  const { model } = init("en");

  for (const message of [
    { kind: "lend-hand" },
    { kind: "page-hidden" },
    { kind: "tick", now: 5 },
    { kind: "reset-confirmed" },
  ] satisfies Message[])
    expect(update(model, message)).toEqual({ model, commands: [] });
});

test("a second load cannot replace a running game", () => {
  const model = run(start(), { kind: "lend-hand" });
  expect(run(model, load(newFarm()))).toBe(model);
});

test("coats grow while the page is closed, and the player hears about it", () => {
  const back = update(init("en").model, load(shorn(), now - 3_600_000)).model;
  expect(playing(back).farm.animals[0]!.coat).toBe(1);
  expect(texts(back)).toEqual(["While you were away, 1 coat has grown back."]);

  const quick = update(init("en").model, load(shorn(), now - 30_000)).model;
  expect(playing(quick).farm.animals[0]!.coat).toBeCloseTo(0.25);
  expect(texts(quick)).toEqual([]);
});

test("a save from the future takes nothing away", () => {
  const model = update(init("en").model, load(shorn(), now + 3_600_000)).model;
  expect(playing(model).farm).toEqual(shorn());
});

test("the summary names what was finished", () => {
  const farm = newFarm();
  const made = { ...farm, made: { ...farm.made, scarf: 2, beanie: 1 } };
  expect(whileAway(farm, made)).toEqual({
    en: "While you were away, 2 scarves got finished and 1 beanie got finished.",
    de: "Während du weg warst: 2 Schals wurden fertig und 1 Mütze wurde fertig.",
  });
  expect(whileAway(farm, farm)).toBeNull();
  expect(whileAway(farm, readOn(farm))).toEqual({
    en: "While you were away, Biscuit moved in.",
    de: "Während du weg warst: Biscuit ist eingezogen.",
  });

  const picked = { ...farm, step: "dye-garden", garden: { ...farm.garden, weld: 0 } };
  const grown = { ...picked, garden: { ...picked.garden, weld: 1 } };
  expect(whileAway(picked, grown)?.de).toBe(
    "Während du weg warst: Im Garten gibt es etwas zu ernten.",
  );
});

test("a clock set back neither undoes growth nor stops saving", () => {
  const back = update(start(shorn()), { kind: "tick", now: now - saveInterval });
  expect(playing(back.model).farm.animals[0]!.coat).toBe(0);
  expect(back.commands).toHaveLength(1);
});

test("progress is saved with its time, at intervals and when the page is hidden", () => {
  const model = start();
  expect(update(model, { kind: "tick", now: now + 100 }).commands).toEqual([]);

  const due = update(model, { kind: "tick", now: now + saveInterval });
  const { farm } = playing(due.model);
  expect(due.commands).toEqual([{ kind: "save", farm, now: now + saveInterval }]);
  expect(update(due.model, { kind: "page-hidden" }).commands).toEqual([
    { kind: "save", farm, now: now + saveInterval },
  ]);
});

test("reset needs a confirmation, starts over and keeps the settings", () => {
  const model = run(
    start(wealthy()),
    { kind: "choose-style", style: "knitted" },
    { kind: "show-button", shown: false },
  );

  expect(update(model, { kind: "reset" })).toEqual({
    model,
    commands: [{ kind: "confirm-reset", language: "en" }],
  });

  const done = update(model, { kind: "reset-confirmed" });
  expect(playing(done.model)).toMatchObject({
    farm: newFarm(),
    chosenStyle: "knitted",
    gatherButton: false,
  });
  expect(done.commands).toEqual([{ kind: "save", farm: newFarm(), now }]);
});

test("the fifth animal points to the animal styles until the notice has been read", () => {
  const buy = { kind: "buy", offer: "sheep" } as const;
  const hint = "You can change the animal style in Settings.";
  const four = run(start(wealthy()), buy, buy, buy);
  expect(texts(four)).not.toContain(hint);

  const five = run(four, buy);
  expect(texts(five)).toContain(hint);
  expect(texts(run(five, { kind: "choose-style", style: "natural" }))).not.toContain(hint);
  const read = run(five, { kind: "tick", now: now + noticeDuration });
  expect(texts(read)).toEqual([]);
  expect(texts(run(read, buy))).not.toContain(hint);
  expect(texts(run(four, { kind: "choose-style", style: "paper" }, buy))).not.toContain(hint);
});

test("the hundredth click points to the button setting unless it was used", () => {
  const model = start({ ...newFarm(), clicks: 98 });
  const click = { kind: "lend-hand" } as const;
  expect(texts(run(model, click))).toEqual([]);
  expect(texts(run(model, click, click))).toHaveLength(1);
  expect(texts(run(model, { kind: "show-button", shown: false }, click, click))).toEqual([]);
});

test("an action that changes nothing leaves the model alone", () => {
  const model = start();
  expect(update(model, { kind: "deliver" }).model).toBe(model);
  expect(update(model, { kind: "sell", recipe: "scarf" }).model).toBe(model);
});

test("a language is chosen at any time, kept by a reset and stored apart from the farm", () => {
  const { model } = init("en");
  const choose = { kind: "choose-language", language: "de" } as const;
  expect(update(model, choose)).toEqual({
    model: { ...model, language: "de" },
    commands: [{ kind: "save-language", language: "de" }],
  });

  const german = run(start(shorn()), choose);
  expect(german.screen).toEqual(start(shorn()).screen);
  expect(update(german, { kind: "reset" }).commands).toEqual([
    { kind: "confirm-reset", language: "de" },
  ]);
  expect(run(german, { kind: "reset-confirmed" }).language).toBe("de");
});
