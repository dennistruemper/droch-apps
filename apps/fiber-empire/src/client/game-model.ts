import {
  advance,
  buyProducer,
  buyProject,
  buyUpgrade,
  gather,
  newGame,
  type AnimalStyleId,
  type Game,
  type ProducerId,
  type ProjectId,
} from "../domain/index.ts";

export const saveInterval = 5_000;
export const noticeDuration = 5_000;

/** A herd of this size shows that the animals can look different. */
export const styleHintHerd = 5;

/** After so many clicks a player knows how to gather and may not need the button. */
export const buttonHintClicks = 100;
export const hintDuration = 10_000;

/** Points to a setting the player has not touched yet. */
export type Hint = { about: "animal-style" | "gather-button"; until: number };

export type Model = {
  screen:
    | { kind: "loading" }
    | {
        kind: "playing";
        game: Game;
        /** Null until the player picks one; the default is on show until then. */
        chosenStyle: AnimalStyleId | null;
        /** Null until the player decides; the button is on show until then. */
        gatherButton: boolean | null;
        /** When production was last added. */
        tickedAt: number;
        savedAt: number;
        /** The latest unlocked achievement, until it has been shown long enough. */
        notice: { achievement: string; until: number } | null;
        hints: readonly Hint[];
      };
  warning: string;
};

export type Message =
  | {
      kind: "loaded";
      game: Game;
      chosenStyle: AnimalStyleId | null;
      gatherButton: boolean | null;
      warning: string;
      now: number;
    }
  | { kind: "tick"; now: number }
  | { kind: "gather" }
  | { kind: "buy-producer"; id: ProducerId }
  | { kind: "buy-project"; id: ProjectId }
  | { kind: "buy-upgrade"; id: string }
  | { kind: "choose-style"; style: AnimalStyleId }
  | { kind: "show-button"; shown: boolean }
  | { kind: "page-hidden" }
  | { kind: "reset" }
  | { kind: "reset-confirmed" }
  | { kind: "storage-failed" };

export type Command =
  | { kind: "load" }
  | { kind: "save"; game: Game }
  | { kind: "save-style"; style: AnimalStyleId }
  | { kind: "save-button"; shown: boolean }
  | { kind: "confirm-reset" };

export type Transition = { model: Model; commands: Command[] };

export function init(): Transition {
  return { model: { screen: { kind: "loading" }, warning: "" }, commands: [{ kind: "load" }] };
}

const herdSize = ({ producers }: Game) => producers.sheep + producers.alpaca;

const without = (hints: readonly Hint[], about: Hint["about"]) =>
  hints.filter((hint) => hint.about !== about);

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };
  const { screen } = model;

  if (message.kind === "storage-failed")
    return {
      model: { ...model, warning: "Your progress can't be saved in this browser." },
      commands: [],
    };

  if (screen.kind === "loading")
    return message.kind === "loaded"
      ? {
          model: {
            screen: {
              kind: "playing",
              game: message.game,
              chosenStyle: message.chosenStyle,
              gatherButton: message.gatherButton,
              tickedAt: message.now,
              savedAt: message.now,
              notice: null,
              hints: [],
            },
            warning: message.warning,
          },
          commands: [],
        }
      : unchanged;

  /** Continues with a changed game and announces an achievement it unlocked. */
  const play = (game: Game, commands: Command[] = []): Transition => {
    if (game === screen.game) return unchanged;
    const until = screen.tickedAt + hintDuration;
    const hints = [...screen.hints];

    if (
      screen.chosenStyle === null &&
      herdSize(screen.game) < styleHintHerd &&
      herdSize(game) >= styleHintHerd
    )
      hints.push({ about: "animal-style", until });

    if (
      screen.gatherButton === null &&
      screen.game.clicks < buttonHintClicks &&
      game.clicks >= buttonHintClicks
    )
      hints.push({ about: "gather-button", until });

    const unlocked = game.achievements.length > screen.game.achievements.length;

    return {
      model: {
        ...model,
        screen: {
          ...screen,
          game,
          notice: unlocked
            ? { achievement: game.achievements.at(-1)!, until: screen.tickedAt + noticeDuration }
            : screen.notice,
          hints,
        },
      },
      commands,
    };
  };

  switch (message.kind) {
    case "loaded":
      return unchanged;
    case "tick": {
      const { now } = message;
      const advanced = play(advance(screen.game, (now - screen.tickedAt) / 1000)).model.screen;

      if (advanced.kind !== "playing") return unchanged;
      const save = Math.abs(now - screen.savedAt) >= saveInterval;

      return {
        model: {
          ...model,
          screen: {
            ...advanced,
            tickedAt: now,
            savedAt: save ? now : screen.savedAt,
            notice: advanced.notice && advanced.notice.until > now ? advanced.notice : null,
            hints: advanced.hints.filter(({ until }) => until > now),
          },
        },
        commands: save ? [{ kind: "save", game: advanced.game }] : [],
      };
    }

    case "gather":
      return play(gather(screen.game));
    case "buy-producer":
      return play(buyProducer(screen.game, message.id));
    case "buy-project":
      return play(buyProject(screen.game, message.id));
    case "buy-upgrade":
      return play(buyUpgrade(screen.game, message.id));
    case "choose-style":
      return {
        model: {
          ...model,
          screen: {
            ...screen,
            chosenStyle: message.style,
            hints: without(screen.hints, "animal-style"),
          },
        },
        commands: [{ kind: "save-style", style: message.style }],
      };
    case "show-button":
      return {
        model: {
          ...model,
          screen: {
            ...screen,
            gatherButton: message.shown,
            hints: without(screen.hints, "gather-button"),
          },
        },
        commands: [{ kind: "save-button", shown: message.shown }],
      };
    case "page-hidden":
      return { model, commands: [{ kind: "save", game: screen.game }] };
    case "reset":
      return { model, commands: [{ kind: "confirm-reset" }] };
    case "reset-confirmed": {
      const game = newGame();

      return {
        model: { ...model, screen: { ...screen, game, notice: null, hints: [] } },
        commands: [{ kind: "save", game }],
      };
    }
  }
}
