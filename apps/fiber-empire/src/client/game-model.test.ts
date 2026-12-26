import { expect, test } from "vitest";
import { newGame, type Game } from "../domain/index.ts";
import {
  init,
  noticeDuration,
  saveInterval,
  update,
  type Message,
  type Model,
} from "./game-model.ts";

function start(game: Game = newGame()) {
  return update(init().model, {
    kind: "loaded",
    game,
    animalStyle: "paper",
    warning: "",
    now: 1_000,
  }).model;
}

function playing(model: Model) {
  if (model.screen.kind !== "playing") throw new Error("Expected a running game");

  return model.screen;
}

const run = (model: Model, ...messages: Message[]) =>
  messages.reduce((current, message) => update(current, message).model, model);

const herd = (): Game => ({ ...newGame(), producers: { ...newGame().producers, sheep: 10 } });

test("nothing plays or saves before the saved game is loaded", () => {
  const { model } = init();

  for (const message of [
    { kind: "gather" },
    { kind: "page-hidden" },
    { kind: "tick", now: 5 },
    { kind: "reset-confirmed" },
  ] satisfies Message[])
    expect(update(model, message)).toEqual({ model, commands: [] });
});

test("a second load cannot replace a running game", () => {
  const model = run(start(), { kind: "gather" });
  expect(
    run(model, {
      kind: "loaded",
      game: newGame(),
      animalStyle: "natural",
      warning: "",
      now: 9,
    }),
  ).toBe(model);
});

test("a throttled background tab catches up, but time away from the page earns nothing", () => {
  const model = run(start(herd()), { kind: "tick", now: 61_000 });
  expect(playing(model).game.fiber).toBeCloseTo(60);
  expect(playing(start(herd())).game.fiber).toBe(0);
});

test("a clock set back neither removes fiber nor stops saving", () => {
  const back = update(start(herd()), { kind: "tick", now: 1_000 - saveInterval });
  expect(playing(back.model).game.fiber).toBe(0);
  expect(back.commands).toHaveLength(1);
  const next = run(back.model, { kind: "tick", now: 2_000 - saveInterval });
  expect(playing(next).game.fiber).toBeCloseTo(1);
});

test("progress is saved at intervals and when the page is hidden", () => {
  const model = start(herd());
  expect(update(model, { kind: "tick", now: 1_100 }).commands).toEqual([]);

  const due = update(model, { kind: "tick", now: 1_000 + saveInterval });
  expect(due.commands).toEqual([{ kind: "save", game: playing(due.model).game }]);
  expect(update(due.model, { kind: "tick", now: 1_100 + saveInterval }).commands).toEqual([]);
  expect(update(model, { kind: "page-hidden" }).commands).toHaveLength(1);
});

test("an achievement is announced and then disappears", () => {
  const model = run(start(), { kind: "gather" });
  expect(playing(model).notice?.achievement).toBe("first-fiber");
  const later = run(model, { kind: "tick", now: 1_000 + noticeDuration });
  expect(playing(later).notice).toBeNull();
});

test("reset needs a confirmation and is saved at once", () => {
  const model = run(start(), { kind: "gather" });
  const asked = update(model, { kind: "reset" });
  expect(asked).toEqual({ model, commands: [{ kind: "confirm-reset" }] });

  const done = update(model, { kind: "reset-confirmed" });
  expect(playing(done.model).game).toEqual(newGame());
  expect(done.commands).toEqual([{ kind: "save", game: newGame() }]);
});

test("a chosen animal style is saved at once and survives a reset", () => {
  const chosen = update(start(), { kind: "choose-style", style: "knitted" });
  expect(chosen.commands).toEqual([{ kind: "save-style", style: "knitted" }]);
  expect(playing(run(chosen.model, { kind: "reset-confirmed" })).animalStyle).toBe("knitted");
});
