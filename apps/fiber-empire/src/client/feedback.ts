import {
  animalKinds,
  animalName,
  byId,
  counted,
  crops,
  currentStep,
  fibers,
  handful,
  knownCrops,
  letterTemplate,
  materials,
  people,
  recipes,
  same,
  treats,
  type CropId,
  type Farm,
  type Localized,
} from "../domain/index.ts";
import { joined, texts } from "./texts.ts";

/** Says in a few words what just happened; everything lasting is visible in the panels. */
export function describe(before: Farm, after: Farm): Localized[] {
  const news: Localized[] = [];

  for (const animal of after.animals) {
    const earlier = before.animals.find(({ id }) => id === animal.id);

    if (!earlier) {
      if (animal.home) news.push(texts.movedIn(animalName(animal)));
      continue;
    }

    const treat = treats.find(({ id }) => animal.tried.includes(id) && !earlier.tried.includes(id));

    if (animal.home && !earlier.home) news.push(texts.trusts(animalName(animal)));
    else if (treat)
      news.push(
        treat.id === animal.likes
          ? texts.favourite(treat.name, animalName(animal))
          : texts.otherTreat(animalName(animal), treat.served),
      );
  }

  const { task } = currentStep(before);

  const finds = task.kind === "search" ? task.spots : task.kind === "mix" ? task.colors : [];

  if (finds.length)
    for (const { id, found } of finds)
      if (!before.found.includes(id) && (after.found.includes(id) || after.step !== before.step))
        news.push(found);

  for (const { id } of people) {
    if (after.helped[id] === before.helped[id]) continue;

    const letter = before.letters.find(
      (other) =>
        letterTemplate(other).from === id && !after.letters.some((kept) => kept.id === other.id),
    );

    if (letter) news.push(texts.thanks(byId(people, id).name, letterTemplate(letter).thanks));
  }

  return news;
}

/** What waited for the player to come back, or null when nothing did. */
export function whileAway(before: Farm, after: Farm): Localized | null {
  const parts: Localized[] = [];

  const ready = after.animals.filter(
    ({ id, home, coat }) =>
      home && coat === 1 && (before.animals.find((other) => other.id === id)?.coat ?? 1) < 1,
  ).length;

  if (ready) parts.push(texts.coatsGrown(ready));

  for (const { id } of recipes) {
    const made = after.made[id] - before.made[id];

    if (made) parts.push(texts.finished(counted(id, made), made));
  }

  if (knownCrops(before).some(({ id }) => before.garden[id] < 1 && after.garden[id] === 1))
    parts.push(texts.gardenGrown);

  for (const animal of after.animals)
    if (animal.home && !before.animals.some(({ id }) => id === animal.id))
      parts.push(texts.arrived(animalName(animal)));

  return parts.length ? texts.whileAway(parts) : null;
}

/** What one press on the yarn ball does now. */
export function handGain({ bench, fluff }: Farm): Localized {
  if (bench.length) return same("−1 s");

  return fluff + 1 < handful
    ? same(`${fluff + 1}/${handful}`)
    : texts.gain(1, byId(fibers, "wool").name);
}

/** What tapping an animal does now: shearing gives fiber, otherwise it only says its name. */
export function tapGain({ animals }: Farm, id: number): Localized {
  const animal = animals.find((other) => other.id === id);

  if (!animal) return same("");

  if (!animal.home || animal.coat < 1) return animalName(animal);
  const { strokes, fleece, fiber, verb } = byId(animalKinds, animal.kind);
  const left = strokes - animal.strokes - 1;

  return left
    ? joined(", ", verb, { en: verb.en.toLowerCase(), de: verb.de.toLowerCase() })
    : texts.gain(fleece, byId(fibers, fiber).name);
}

/** What picking a plant does now. */
export function pickGain({ garden }: Farm, id: CropId): Localized {
  const { name, amount, gives } = byId(crops, id);

  return garden[id] < 1 ? name : texts.gain(amount, byId(materials, gives).name);
}
