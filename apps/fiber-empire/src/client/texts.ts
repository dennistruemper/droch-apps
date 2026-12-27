import { amount, inline, same, type Localized } from "../domain/index.ts";

/** The words around the game: controls, headings, notices and names for screen readers. */

type Texts = Record<string, Localized | ((...values: never[]) => Localized)>;

const buttons = (verb: Localized, price: number): Localized => ({
  en: `${verb.en} · ${amount(price).en} buttons`,
  de: `${verb.de} · ${amount(price).de} Knöpfe`,
});

/** Joins parts that read the same way in every language, such as "Shear, Biscuit". */
export const joined = (separator: string, ...parts: readonly Localized[]): Localized => ({
  en: parts.map(({ en }) => en).join(separator),
  de: parts.map(({ de }) => de).join(separator),
});

const listed = (parts: readonly string[], and: string) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)!}` : (parts[0] ?? "");

export const sectionNames = {
  Story: { en: "Story", de: "Story" },
  Animals: { en: "Animals", de: "Tiere" },
  Garden: { en: "Garden", de: "Garten" },
  Craft: { en: "Craft", de: "Werkeln" },
  Market: { en: "Market", de: "Markt" },
  Book: { en: "Book", de: "Buch" },
} as const satisfies Texts;

export const taskNames = {
  sheep: { en: "Shear sheep", de: "Schafe scheren" },
  alpaca: { en: "Shear alpacas", de: "Alpakas scheren" },
  angora: { en: "Brush a bunny", de: "Ein Kaninchen bürsten" },
  goat: { en: "Comb goats", de: "Ziegen kämmen" },
} as const satisfies Texts;

export const texts = {
  // The page around the farm
  buttons: { en: "Buttons", de: "Knöpfe" },
  navigation: { en: "App navigation", de: "App-Navigation" },
  allApps: { en: "All apps", de: "Alle Apps" },
  language: { en: "Language", de: "Sprache" },
  animalStyle: { en: "Animal style", de: "Aussehen der Tiere" },
  showGatherButton: { en: "Show gather button", de: "Sammelknopf anzeigen" },
  resetGame: { en: "Reset game", de: "Spiel zurücksetzen" },
  confirmReset: {
    en: "Reset the game? The story starts over and your farm will be lost.",
    de: "Spiel zurücksetzen? Die Geschichte beginnt von vorn, und dein Hof geht verloren.",
  },
  farmBook: { en: "Farm book", de: "Hofbuch" },
  wholeFarm: { en: "Whole farm", de: "Ganzer Hof" },
  waiting: { en: "ready", de: "bereit" },

  // The farm
  farm: { en: "Farm", de: "Hof" },
  lendHand: { en: "Lend a hand", de: "Mit anpacken" },
  gather: { en: "Gather loose wool", de: "Lose Wolle sammeln" },
  noFarm: {
    en: "The 3D farm needs WebGL, which this browser doesn’t provide.",
    de: "Der 3D-Hof braucht WebGL, und das bietet dieser Browser nicht.",
  },
  styleFailed: (style: Localized) => ({
    en: `${style.en} animals couldn’t be loaded. Check your connection, then choose them again.`,
    de: `Das Aussehen „${style.de}“ konnte nicht geladen werden. Prüfe deine Verbindung und wähle es dann noch einmal.`,
  }),
  gain: (count: number, material: Localized) => ({
    en: `+${count} ${inline(material).en}`,
    de: `+${count} ${material.de}`,
  }),

  // Notices and warnings
  styleHint: {
    en: "You can change the animal style in Settings.",
    de: "In den Einstellungen kannst du das Aussehen der Tiere ändern.",
  },
  buttonHint: {
    en: "The yarn ball does the same as its button. You can hide the button in Settings.",
    de: "Das Wollknäuel kann dasselbe wie sein Sammelknopf. Du kannst den Knopf in den Einstellungen ausblenden.",
  },
  saveFailed: {
    en: "Your progress can’t be saved in this browser.",
    de: "Dein Fortschritt kann in diesem Browser nicht gespeichert werden.",
  },
  loadFailed: {
    en: "Your saved game couldn’t be loaded, so this is a new one.",
    de: "Dein Spielstand konnte nicht geladen werden, deshalb ist das hier ein neues Spiel.",
  },
  movedIn: ({ en, de }: Localized) => ({
    en: `${en} has moved in.`,
    de: `${de} ist eingezogen.`,
  }),
  trusts: ({ en, de }: Localized) => ({
    en: `${en} trusts you and has moved in.`,
    de: `${de} vertraut dir und ist eingezogen.`,
  }),
  favourite: (treat: Localized, animal: Localized) => ({
    en: `${treat.en}! ${animal.en}’s favourite.`,
    de: `${treat.de}! Das mag ${animal.de} am liebsten.`,
  }),
  otherTreat: (animal: Localized, served: Localized) => ({
    en: `${animal.en} eats ${served.en}, but would prefer something else.`,
    de: `${animal.de} frisst ${served.de}, hätte aber lieber etwas anderes.`,
  }),
  thanks: (person: Localized, words: Localized) => ({
    en: `${person.en}: “${words.en}”`,
    de: `${person.de}: „${words.de}“`,
  }),
  whileAway: (parts: readonly Localized[]) => {
    const german = listed(
      parts.map(({ de }) => de),
      "und",
    );

    return {
      en: `While you were away, ${listed(
        parts.map(({ en }) => en),
        "and",
      )}.`,
      // After the colon a whole sentence begins.
      de: `Während du weg warst: ${german.charAt(0).toUpperCase()}${german.slice(1)}.`,
    };
  },
  coatsGrown: (count: number) => ({
    en: `${count} ${count === 1 ? "coat has" : "coats have"} grown back`,
    de: count === 1 ? "1 Fell ist nachgewachsen" : `${count} Felle sind nachgewachsen`,
  }),
  finished: (goods: Localized, count: number) => ({
    en: `${goods.en} got finished`,
    de: `${goods.de} ${count === 1 ? "wurde" : "wurden"} fertig`,
  }),
  gardenGrown: {
    en: "the garden is ready to be picked",
    de: "im Garten gibt es etwas zu ernten",
  },
  arrived: ({ en, de }: Localized) => ({ en: `${en} moved in`, de: `${de} ist eingezogen` }),

  // Amounts
  outOf: (count: number, all: number) => ({
    en: `${amount(count).en} of ${amount(all).en}`,
    de: `${amount(count).de} von ${amount(all).de}`,
  }),
  readyOf: (count: number, wanted: number) => ({
    en: `${amount(count).en} of ${amount(wanted).en} ready`,
    de: `${amount(count).de} von ${amount(wanted).de} fertig`,
  }),
  ready: (count: number) => ({
    en: `${amount(count).en} ready`,
    de: `${amount(count).de} fertig`,
  }),
  secondsLeft: (seconds: number) => ({ en: `${seconds} s left`, de: `noch ${seconds} s` }),
  times: (count: number) => joined("", amount(count), same("×")),

  // Story and letters
  chapter: (number: number, title: Localized) => ({
    en: `Chapter ${number}: ${title.en}`,
    de: `Kapitel ${number}: ${title.de}`,
  }),
  letters: { en: "Letters", de: "Briefe" },
  give: (price: number) => buttons({ en: "Give", de: "Geben" }, price),
  giveTo: ({ en, de }: Localized) => ({ en: `Give to ${en}`, de: `${de} geben` }),
  swapLetter: { en: "Swap letter", de: "Brief tauschen" },
  swapLetterFrom: ({ en, de }: Localized) => ({
    en: `Swap the letter from ${en}`,
    de: `Brief tauschen, ${de}`,
  }),
  answerLetters: { en: "Answer letters", de: "Briefe beantworten" },
  winTrust: { en: "Win their trust with treats", de: "Mit Leckerli Vertrauen gewinnen" },
  lookAround: { en: "Look around the farm", de: "Auf dem Hof umsehen" },
  pickDyes: { en: "Pick the dye plants", de: "Färberpflanzen ernten" },
  collectCocoons: { en: "Collect empty cocoons", de: "Leere Kokons sammeln" },
  make: (recipe: Localized) => ({
    en: `Make ${inline(recipe).en}`,
    de: `${recipe.de} anfertigen`,
  }),
  giveTime: { en: "Give it time", de: "Zeit lassen" },
  mixColours: { en: "Mix the colours", de: "Farben mischen" },
  firstPot: { en: "First pot", de: "Erster Topf" },
  secondPot: { en: "Second pot", de: "Zweiter Topf" },
  wrongColour: (colour: Localized) => ({
    en: `“A lovely ${inline(colour).en},” says Linnea. “But no.”`,
    de: `„Ein schönes ${colour.de}“, sagt Linnea. „Aber nein.“`,
  }),
  showLinnea: { en: "Show Linnea", de: "Linnea zeigen" },

  // Animals
  fondness: (hearts: number, most: number) => ({
    en: `Fondness ${hearts} of ${most}`,
    de: `Zuneigung ${hearts} von ${most}`,
  }),
  shy: { en: "Keeps its distance", de: "Hält Abstand" },
  coatOf: ({ en, de }: Localized) => ({ en: `${en}’s coat`, de: `Fell von ${de}` }),
  loves: (treat: Localized) => ({
    en: `Loves ${inline(treat).en}`,
    de: `Am liebsten: ${treat.de}`,
  }),
  dislikes: (treats: readonly Localized[]) => ({
    en: `Not so keen on ${joined(" or ", ...treats.map(inline)).en}`,
    de: `Nicht so gern: ${joined(" oder ", ...treats).de}`,
  }),
  treat: { en: "Treat", de: "Füttern" },
  treatTo: (animal: Localized, treat: Localized) => ({
    en: `Treat ${animal.en} to ${inline(treat).en}`,
    de: `${animal.de} füttern: ${treat.de}`,
  }),
  treatToGive: { en: "Treat to give", de: "Leckerli zum Füttern" },
  treats: { en: "Treats", de: "Leckerli" },

  // Garden
  grown: ({ en, de }: Localized) => ({ en: `${en}, grown`, de: `${de}, Wachstum` }),
  pick: { en: "Pick", de: "Ernten" },
  pickCrop: (crop: Localized) => ({ en: `Pick, ${inline(crop).en}`, de: `${crop.de} ernten` }),

  // Workbench
  noWoolYet: {
    en: "Nana’s needles are waiting. You need some wool first.",
    de: "Omas Nadeln warten schon. Du brauchst nur noch etwas Wolle.",
  },
  workbench: { en: "Workbench", de: "Werkbank" },
  next: { en: "Next:", de: "Danach:" },
  craft: { en: "Craft", de: "Anfertigen" },
  craftRecipe: (recipe: Localized) => ({
    en: `Craft ${inline(recipe).en}`,
    de: `${recipe.de} anfertigen`,
  }),
  sell: (price: number) => ({
    en: `Sell · ${amount(price).en}`,
    de: `Verkaufen · ${amount(price).de}`,
  }),
  sellRecipe: (price: number, recipe: Localized) =>
    joined(", ", buttons({ en: "Sell", de: "Verkaufen" }, price), inline(recipe)),

  // Market
  marketClosed: {
    en: "The market opens once the neighbours know you.",
    de: "Der Markt öffnet, sobald die Nachbarn dich kennen.",
  },
  buy: (price: number) => buttons({ en: "Buy", de: "Kaufen" }, price),

  // Book
  tapestry: { en: "Nana’s tapestry", de: "Omas Wandteppich" },
  missing: { en: "Still missing", de: "Fehlt noch" },
  friends: { en: "Friends", de: "Freunde" },
  helped: (count: number) => ({
    en: `Helped ${amount(count).en}×`,
    de: `${amount(count).de}× geholfen`,
  }),
  handmade: { en: "Made by hand", de: "Handgemacht" },
  storySoFar: { en: "The story so far", de: "Was bisher geschah" },
  oldDays: (count: number) => ({
    en: `From the old days (${count})`,
    de: `Aus alten Zeiten (${count})`,
  }),
} as const satisfies Texts;
