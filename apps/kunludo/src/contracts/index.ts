import * as v from "valibot";
import {
  finiteNumberSchema,
  integerBetween,
  integerSchema,
  uuidSchema,
} from "@repo/shared/validation";

export const appDefinition = {
  id: "kunludo",
  title: "Kunludo",
  description: "Deine Teams. Ein Spielplan.",
  themes: { light: "paper", dark: "ink" },
} as const;

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(80));
const name = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100));

/** Trimmed text a person types; `missing` is reported only when `min` is 1. */
const text = (max: number, tooLong: string, missing?: string) =>
  missing
    ? v.pipe(v.string(missing), v.trim(), v.minLength(1, missing), v.maxLength(max, tooLong))
    : v.pipe(v.string(tooLong), v.trim(), v.maxLength(max, tooLong));

export const answerSchema = v.picklist(
  ["yes", "maybe", "no"],
  "Bitte antworte mit Ja, Vielleicht oder Nein.",
);

export type Answer = v.InferOutput<typeof answerSchema>;

const time = integerBetween(0, 4102444800000, "Bitte gib gültige Zeiten für Beginn und Ende an.");

export const windowSchema = v.pipe(
  v.object({
    start: time,
    end: time,
    buffer: integerBetween(0, 360, "Der Puffer muss zwischen 0 und 360 Minuten liegen."),
  }),
  v.check(
    (window) => window.end > window.start && window.end - window.start <= 86400000,
    "Ende muss nach Beginn liegen (maximal 24 Stunden).",
  ),
);

const matchInputEntries = {
  opponent: text(
    100,
    "Der Gegner darf höchstens 100 Zeichen lang sein.",
    "Bitte gib einen Gegner ein.",
  ),
  venue: text(200, "Der Spielort darf höchstens 200 Zeichen lang sein."),
  home: v.boolean(),
  window: windowSchema,
};

export const matchInputSchema = v.object(matchInputEntries);

export type MatchInput = v.InferOutput<typeof matchInputSchema>;

export const responseSchema = v.object({ answer: answerSchema, revision: integerSchema });

export const proposalSchema = v.object({
  id,
  window: windowSchema,
  votes: v.record(v.string(), answerSchema),
  by: id,
});

export const gameSchema = v.object({
  ...matchInputEntries,
  id,
  revision: integerSchema,
  cancelled: v.boolean(),
  responses: v.record(v.string(), responseSchema),
  proposals: v.array(proposalSchema),
  reserves: v.array(id),
  sourceUid: v.nullable(v.string()),
  sourceName: v.nullable(v.string()),
  notice: v.string(),
});

export type Game = v.InferOutput<typeof gameSchema>;

export type Proposal = v.InferOutput<typeof proposalSchema>;

export const teamDataSchema = v.object({ games: v.array(gameSchema) });

const teamInputEntries = {
  name: text(
    100,
    "Der Teamname darf höchstens 100 Zeichen lang sein.",
    "Bitte gib einen Teamnamen ein.",
  ),
  club: text(100, "Verein / Kategorie darf höchstens 100 Zeichen lang sein."),
  needed: integerBetween(1, 100, "Bitte gib 1 bis 100 benötigte Spieler an."),
  timezone: v.pipe(
    v.string("Ungültige Zeitzone"),
    v.maxLength(80, "Ungültige Zeitzone"),
    v.check((timeZone) => {
      try {
        new Intl.DateTimeFormat("de", { timeZone });

        return true;
      } catch {
        return false;
      }
    }, "Ungültige Zeitzone"),
  ),
};

export const teamInputSchema = v.strictObject(teamInputEntries);

export type TeamInput = v.InferOutput<typeof teamInputSchema>;

const pinMessage = "Die Team-PIN besteht aus 6 Buchstaben oder Ziffern.";

const actionSchema = v.variant("kind", [
  v.object({ kind: v.literal("create-team"), team: teamInputSchema }),
  v.object({
    kind: v.literal("join"),
    teamId: v.pipe(
      v.string("Bitte gib die Team-ID ein."),
      v.minLength(1, "Bitte gib die Team-ID ein."),
      v.maxLength(80, "Team-ID oder PIN ungültig."),
    ),
    pin: v.pipe(
      v.string(pinMessage),
      v.trim(),
      v.toUpperCase(),
      v.regex(/^[A-Z0-9]{6}$/u, pinMessage),
    ),
  }),
  v.object({ kind: v.literal("settings"), teamId: id, team: teamInputSchema }),
  v.object({ kind: v.literal("promote"), teamId: id, userId: id }),
  v.object({ kind: v.literal("remove"), teamId: id, userId: id }),
  v.object({
    kind: v.literal("add-guest"),
    teamId: id,
    name: text(100, "Der Name darf höchstens 100 Zeichen lang sein.", "Bitte gib einen Namen ein."),
  }),
  v.object({ kind: v.literal("rotate"), teamId: id }),
  v.object({ kind: v.literal("create-game"), teamId: id, game: matchInputSchema }),
  v.object({ kind: v.literal("edit-game"), teamId: id, gameId: id, game: matchInputSchema }),
  v.object({ kind: v.literal("cancel"), teamId: id, gameId: id }),
  v.object({ kind: v.literal("answer"), teamId: id, gameId: id, answer: answerSchema }),
  v.object({
    kind: v.literal("set-answer"),
    teamId: id,
    gameId: id,
    userId: id,
    answer: answerSchema,
  }),
  v.object({ kind: v.literal("commit"), teamId: id, gameId: id }),
  v.object({ kind: v.literal("release"), teamId: id, gameId: id }),
  v.object({ kind: v.literal("propose"), teamId: id, gameId: id, window: windowSchema }),
  v.object({
    kind: v.literal("vote"),
    teamId: id,
    gameId: id,
    proposalId: id,
    answer: answerSchema,
  }),
  v.object({ kind: v.literal("adopt"), teamId: id, gameId: id, proposalId: id }),
  v.object({ kind: v.literal("reserve"), teamId: id, gameId: id, userId: id, add: v.boolean() }),
  v.object({
    kind: v.literal("import"),
    teamId: id,
    calendar: v.pipe(
      v.string("Bitte wähle eine Kalenderdatei aus."),
      v.maxLength(500000, "Datei zu groß (maximal 500 KB)."),
    ),
    ownName: text(
      100,
      "Der Teamname im Kalender darf höchstens 100 Zeichen lang sein.",
      "Kein eindeutiges Team erkannt. Bitte importiere einen Spielplan, in dem dein Team in jedem Spiel vorkommt.",
    ),
    selected: v.pipe(
      v.array(v.pipe(v.string(), v.maxLength(300, "Ungültige Spielauswahl."))),
      v.minLength(1, "Bitte wähle mindestens ein Spiel aus."),
      v.maxLength(500, "Bitte wähle höchstens 500 Spiele auf einmal aus."),
    ),
  }),
]);

export type Action = v.InferOutput<typeof actionSchema>;

export const commandSchema = v.object({
  commandId: uuidSchema,
  version: v.pipe(integerSchema, v.minValue(0)),
  action: actionSchema,
});

export type Command = v.InferOutput<typeof commandSchema>;

const roleSchema = v.picklist(["admin", "member"]);

/** `guest`: a person without an account whom the team's admins manage. */
const memberEntries = { id, name, role: roleSchema, guest: v.boolean() };

export const memberSchema = v.object(memberEntries);

export const teamSchema = v.strictObject({
  ...teamInputEntries,
  id,
  role: roleSchema,
  members: v.array(memberSchema),
});

export type Team = v.InferOutput<typeof teamSchema>;

export const stateSchema = v.picklist([
  "unanswered",
  "yes",
  "no",
  "maybe",
  "stale",
  "pending",
  "elsewhere",
  "committed",
]);

export const gameViewSchema = v.object({
  id,
  teamId: id,
  opponent: name,
  venue: v.string(),
  home: v.boolean(),
  window: windowSchema,
  revision: finiteNumberSchema,
  cancelled: v.boolean(),
  notice: v.string(),
  imported: v.boolean(),
  calendarUid: v.nullable(v.string()),
  mine: stateSchema,
  conflicts: v.array(id),
  sameDay: v.array(id),
  committed: v.boolean(),
  ready: finiteNumberSchema,
  uncertain: finiteNumberSchema,
  needed: finiteNumberSchema,
  members: v.array(v.object({ ...memberEntries, state: stateSchema, reserve: v.boolean() })),
  proposals: v.array(
    v.object({
      id,
      window: windowSchema,
      mine: v.nullable(answerSchema),
      yes: finiteNumberSchema,
      maybe: finiteNumberSchema,
      no: finiteNumberSchema,
    }),
  ),
});

export type GameView = v.InferOutput<typeof gameViewSchema>;

export const snapshotSchema = v.object({
  version: integerSchema,
  teams: v.array(teamSchema),
  games: v.array(gameViewSchema),
});

export type Snapshot = v.InferOutput<typeof snapshotSchema>;

export const resultSchema = v.object({
  snapshot: snapshotSchema,
  teamId: v.optional(v.string()),
  message: v.string(),
});

export const codeSchema = v.object({
  teamId: id,
  pin: v.pipe(v.string(), v.regex(/^[A-Z0-9]{6}$/u)),
  version: v.pipe(integerSchema, v.minValue(0)),
});
