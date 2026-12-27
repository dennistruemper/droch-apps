import * as v from "valibot";
import { fondest, newFarm, treatRoom, type Farm } from "./farm.ts";
import { animalKinds, crops, materials, people, recipes, treats, type CropId } from "./goods.ts";
import { keepsakes } from "./keepsakes.ts";
import { letterTemplates } from "./letters.ts";
import { story } from "./story.ts";

const amount = v.pipe(v.number(), v.finite(), v.minValue(0));
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const added = v.optional(count, 0);
const share = v.pipe(v.number(), v.minValue(0), v.maxValue(1));

const idOf = <Id extends string>(list: readonly { readonly id: Id }[]) =>
  v.picklist(list.map(({ id }) => id));

const unique = <Id extends string>(id: v.GenericSchema<Id>) =>
  v.pipe(
    v.array(id),
    v.check((ids) => new Set(ids).size === ids.length, "Duplicate ID"),
  );

/** What later chapters added is missing in earlier saves. */
const counts = <Id extends string>(list: readonly { readonly id: Id }[]) =>
  // SAFETY: every ID of the list becomes a key.
  v.object(Object.fromEntries(list.map(({ id }) => [id, added])) as Record<Id, typeof added>);

/** Fluff was called Puff in earlier saves. */
const animalName = v.pipe(
  v.string(),
  v.transform((name) => (name === "Puff" ? "Fluff" : name)),
);

const farm = v.object({
  animals: v.array(
    v.object({
      id: count,
      kind: idOf(animalKinds),
      name: animalName,
      character: count,
      likes: idOf(treats),
      home: v.boolean(),
      coat: share,
      strokes: count,
      fondness: v.pipe(count, v.maxValue(fondest)),
      tried: unique(idOf(treats)),
    }),
  ),
  fibers: counts(materials),
  garden: v.optional(
    // SAFETY: every ID of the list becomes a key.
    v.object(
      Object.fromEntries(crops.map(({ id }) => [id, share])) as Record<CropId, typeof share>,
    ),
    newFarm().garden,
  ),
  goods: counts(recipes),
  buttons: count,
  treats: v.pipe(count, v.maxValue(treatRoom)),
  treatGrowth: amount,
  bench: v.array(v.object({ recipe: idOf(recipes), left: amount })),
  fluff: count,
  helpers: v.object({
    "spinning-wheel": count,
    barn: count,
    "yarn-shop": count,
    "watering-can": added,
  }),
  step: idOf(story),
  progress: amount,
  found: unique(v.string()),
  letters: v.array(v.object({ id: count, template: idOf(letterTemplates) })),
  serial: count,
  helped: counts(people),
  made: counts(recipes),
  tended: counts(animalKinds),
  clicks: count,
  keepsakes: unique(idOf(keepsakes)),
});

const current = v.object({ version: v.literal(2), savedAt: amount, farm });

/** The first version was another game; only its achievements move over. */
const first = v.object({
  version: v.literal(1),
  game: v.object({ achievements: unique(idOf(keepsakes)) }),
});

export type Saved = { savedAt: number | null; farm: Farm };

/** Reads what storage holds. Throws when it is neither version. */
export function readSave(value: unknown): Saved {
  const saved = v.parse(v.variant("version", [current, first]), value);

  return saved.version === 2
    ? { savedAt: saved.savedAt, farm: saved.farm }
    : { savedAt: null, farm: newFarm(saved.game.achievements) };
}

export const writeSave = (state: Farm, now: number) => ({ version: 2, savedAt: now, farm: state });
