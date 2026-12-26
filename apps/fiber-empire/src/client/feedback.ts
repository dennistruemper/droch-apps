import {
  animalKinds,
  byId,
  counted,
  crops,
  currentStep,
  handful,
  knownCrops,
  letterTemplate,
  people,
  recipes,
  treats,
  type CropId,
  type Farm,
} from "../domain/index.ts";

/** Says in a few words what just happened; everything lasting is visible in the panels. */
export function describe(before: Farm, after: Farm): string[] {
  const texts: string[] = [];

  for (const animal of after.animals) {
    const earlier = before.animals.find(({ id }) => id === animal.id);

    if (!earlier) {
      if (animal.home) texts.push(`${animal.name} has moved in.`);
      continue;
    }

    const treat = treats.find(({ id }) => animal.tried.includes(id) && !earlier.tried.includes(id));

    if (animal.home && !earlier.home) texts.push(`${animal.name} trusts you and has moved in.`);
    else if (treat)
      texts.push(
        treat.id === animal.likes
          ? `${treat.name}! ${animal.name}’s favourite.`
          : `${animal.name} eats the ${treat.name.toLowerCase()}, but would prefer something else.`,
      );
  }

  const { task } = currentStep(before);

  const finds = task.kind === "search" ? task.spots : task.kind === "mix" ? task.colors : [];

  if (finds.length)
    for (const { id, found } of finds)
      if (!before.found.includes(id) && (after.found.includes(id) || after.step !== before.step))
        texts.push(found);

  for (const { id } of people) {
    if (after.helped[id] === before.helped[id]) continue;

    const letter = before.letters.find(
      (other) =>
        letterTemplate(other).from === id && !after.letters.some((kept) => kept.id === other.id),
    );

    if (letter) texts.push(`${byId(people, id).name}: “${letterTemplate(letter).thanks}”`);
  }

  return texts;
}

const list = (parts: string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}` : (parts[0] ?? "");

/** What waited for the player to come back, or null when nothing did. */
export function whileAway(before: Farm, after: Farm): string | null {
  const parts: string[] = [];

  const ready = after.animals.filter(
    ({ id, home, coat }) =>
      home && coat === 1 && (before.animals.find((other) => other.id === id)?.coat ?? 1) < 1,
  ).length;

  if (ready) parts.push(`${ready} ${ready > 1 ? "coats have" : "coat has"} grown back`);

  for (const { id } of recipes) {
    const made = after.made[id] - before.made[id];

    if (made) parts.push(`${counted(id, made)} got finished`);
  }

  if (knownCrops(before).some(({ id }) => before.garden[id] < 1 && after.garden[id] === 1))
    parts.push("the garden is ready to be picked");

  for (const { id, name, home } of after.animals)
    if (home && !before.animals.some((other) => other.id === id)) parts.push(`${name} moved in`);

  return parts.length ? `While you were away, ${list(parts)}.` : null;
}

/** What one press on the yarn ball does now. */
export function handGain({ bench, fluff }: Farm) {
  if (bench.length) return "−1 s";

  return fluff + 1 < handful ? `${fluff + 1}/${handful}` : "+1 wool";
}

/** What tapping an animal does now: shearing gives fiber, otherwise it only says its name. */
export function tapGain({ animals }: Farm, id: number) {
  const animal = animals.find((other) => other.id === id);

  if (!animal) return "";

  if (!animal.home || animal.coat < 1) return animal.name;
  const { strokes, fleece, fiber, verb } = byId(animalKinds, animal.kind);
  const left = strokes - animal.strokes - 1;

  return left ? `${verb}, ${verb.toLowerCase()}` : `+${fleece} ${fiber}`;
}

/** What picking a plant does now. */
export function pickGain({ garden }: Farm, id: CropId) {
  const { name, amount, gives } = byId(crops, id);

  return garden[id] < 1 ? name : `+${amount} ${gives}`;
}
