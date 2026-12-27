import {
  advance,
  answerLetter,
  buy,
  craft,
  deliver,
  giveTreat,
  lendHand,
  mix,
  newFarm,
  passLetter,
  pick,
  readOn,
  search,
  sell,
  tend,
  type AnimalStyleId,
  type CropId,
  type DyeId,
  type Farm,
  type Language,
  type Localized,
  type OfferId,
  type RecipeId,
  type TreatId,
} from "../domain/index.ts";
import { describe, whileAway } from "./feedback.ts";
import { texts } from "./texts.ts";

export const saveInterval = 5_000;
export const noticeDuration = 9_000;

/** A herd of this size shows that the animals can look different. */
export const styleHintHerd = 5;

/** After so many clicks a player knows how to gather and may not need the button. */
export const buttonHintClicks = 100;

/** Shorter breaks need no summary. */
const awayAfter = 60_000;
const mostNotices = 3;

export type Notice = {
  id: number;
  text: Localized;
  until: number;
  /** The setting it points to; using that setting ends the notice. */
  about?: "animal-style" | "gather-button";
};

export type Playing = {
  kind: "playing";
  farm: Farm;
  /** Null until the player picks one; the default is on show until then. */
  chosenStyle: AnimalStyleId | null;
  /** Null until the player decides; the button is on show until then. */
  gatherButton: boolean | null;
  /** When the farm last moved on. */
  tickedAt: number;
  savedAt: number;
  notices: readonly Notice[];
  noticeCount: number;
};

export type Model = {
  screen: { kind: "loading" } | Playing;
  language: Language;
  warning: Localized | null;
};

/** Everything a player can do on the farm. */
export type FarmAction =
  | { kind: "lend-hand" }
  | { kind: "tend"; animal: number }
  | { kind: "give-treat"; animal: number; treat: TreatId }
  | { kind: "craft"; recipe: RecipeId }
  | { kind: "sell"; recipe: RecipeId }
  | { kind: "buy"; offer: OfferId }
  | { kind: "answer-letter"; letter: number }
  | { kind: "pass-letter"; letter: number }
  | { kind: "read-on" }
  | { kind: "deliver" }
  | { kind: "search"; spot: string }
  | { kind: "pick"; crop: CropId }
  | { kind: "mix"; first: DyeId; second: DyeId };

export type Message =
  | FarmAction
  | {
      kind: "loaded";
      farm: Farm;
      /** When the farm was saved; null for one that starts now. */
      savedAt: number | null;
      chosenStyle: AnimalStyleId | null;
      gatherButton: boolean | null;
      warning: Localized | null;
      now: number;
    }
  | { kind: "tick"; now: number }
  | { kind: "choose-language"; language: Language }
  | { kind: "choose-style"; style: AnimalStyleId }
  | { kind: "show-button"; shown: boolean }
  | { kind: "page-hidden" }
  | { kind: "reset" }
  | { kind: "reset-confirmed" }
  | { kind: "storage-failed" };

export type Command =
  | { kind: "load" }
  | { kind: "save"; farm: Farm; now: number }
  | { kind: "save-language"; language: Language }
  | { kind: "save-style"; style: AnimalStyleId }
  | { kind: "save-button"; shown: boolean }
  | { kind: "confirm-reset"; language: Language };

export type Transition = { model: Model; commands: Command[] };

export function init(language: Language): Transition {
  return {
    model: { screen: { kind: "loading" }, language, warning: null },
    commands: [{ kind: "load" }],
  };
}

function act(farm: Farm, action: FarmAction): Farm {
  switch (action.kind) {
    case "lend-hand":
      return lendHand(farm);
    case "tend":
      return tend(farm, action.animal);
    case "give-treat":
      return giveTreat(farm, action.animal, action.treat);
    case "craft":
      return craft(farm, action.recipe);
    case "sell":
      return sell(farm, action.recipe);
    case "buy":
      return buy(farm, action.offer);
    case "answer-letter":
      return answerLetter(farm, action.letter);
    case "pass-letter":
      return passLetter(farm, action.letter);
    case "read-on":
      return readOn(farm);
    case "deliver":
      return deliver(farm);
    case "search":
      return search(farm, action.spot);
    case "pick":
      return pick(farm, action.crop);
    case "mix":
      return mix(farm, action.first, action.second);
    default:
      return action satisfies never;
  }
}

function announce(screen: Playing, text: Localized, about?: Notice["about"]): Playing {
  const notice: Notice = {
    id: screen.noticeCount,
    text,
    until: screen.tickedAt + noticeDuration,
    ...(about && { about }),
  };

  return {
    ...screen,
    noticeCount: screen.noticeCount + 1,
    notices: [...screen.notices, notice].slice(-mostNotices),
  };
}

const without = (notices: readonly Notice[], about: Notice["about"]) =>
  notices.filter((notice) => notice.about !== about);

const herdSize = ({ animals }: Farm) => animals.filter(({ home }) => home).length;

/** Goes on with a changed farm and says what the change was. */
function proceed(screen: Playing, farm: Farm): Playing {
  let next: Playing = { ...screen, farm };

  for (const text of describe(screen.farm, farm)) next = announce(next, text);

  if (
    screen.chosenStyle === null &&
    herdSize(screen.farm) < styleHintHerd &&
    herdSize(farm) >= styleHintHerd
  )
    next = announce(next, texts.styleHint, "animal-style");

  if (
    screen.gatherButton === null &&
    screen.farm.clicks < buttonHintClicks &&
    farm.clicks >= buttonHintClicks
  )
    next = announce(next, texts.buttonHint, "gather-button");

  return next;
}

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };
  const { screen } = model;

  if (message.kind === "storage-failed")
    return {
      model: { ...model, warning: texts.saveFailed },
      commands: [],
    };

  if (message.kind === "choose-language")
    return {
      model: { ...model, language: message.language },
      commands: [{ kind: "save-language", language: message.language }],
    };

  if (screen.kind === "loading") {
    if (message.kind !== "loaded") return unchanged;
    const { farm, savedAt, chosenStyle, gatherButton, warning, now } = message;
    const away = savedAt === null ? 0 : Math.max(0, now - savedAt);
    const rested = advance(farm, away / 1000);
    const summary = away > awayAfter ? whileAway(farm, rested) : null;

    const playing: Playing = {
      kind: "playing",
      farm: rested,
      chosenStyle,
      gatherButton,
      tickedAt: now,
      savedAt: now,
      notices: [],
      noticeCount: 0,
    };

    return {
      model: { ...model, screen: summary ? announce(playing, summary) : playing, warning },
      commands: [],
    };
  }

  const go = (next: Playing, commands: Command[] = []): Transition => ({
    model: { ...model, screen: next },
    commands,
  });

  switch (message.kind) {
    case "loaded":
      return unchanged;
    case "tick": {
      const { now } = message;
      const save = Math.abs(now - screen.savedAt) >= saveInterval;
      const farm = advance(screen.farm, (now - screen.tickedAt) / 1000);
      const next = proceed({ ...screen, tickedAt: now }, farm);

      return go(
        {
          ...next,
          savedAt: save ? now : screen.savedAt,
          notices: next.notices.filter(({ until }) => until > now),
        },
        save ? [{ kind: "save", farm, now }] : [],
      );
    }

    case "choose-style":
      return go(
        {
          ...screen,
          chosenStyle: message.style,
          notices: without(screen.notices, "animal-style"),
        },
        [{ kind: "save-style", style: message.style }],
      );
    case "show-button":
      return go(
        {
          ...screen,
          gatherButton: message.shown,
          notices: without(screen.notices, "gather-button"),
        },
        [{ kind: "save-button", shown: message.shown }],
      );
    case "page-hidden":
      return { model, commands: [{ kind: "save", farm: screen.farm, now: screen.tickedAt }] };
    case "reset":
      return { model, commands: [{ kind: "confirm-reset", language: model.language }] };
    case "reset-confirmed": {
      const farm = newFarm();

      return go({ ...screen, farm, notices: [] }, [{ kind: "save", farm, now: screen.tickedAt }]);
    }

    case "lend-hand":
    case "tend":
    case "give-treat":
    case "craft":
    case "sell":
    case "buy":
    case "answer-letter":
    case "pass-letter":
    case "read-on":
    case "deliver":
    case "search":
    case "pick":
    case "mix": {
      const farm = act(screen.farm, message);

      return farm === screen.farm ? unchanged : go(proceed(screen, farm));
    }
  }
}
