/** The looks a player can give the animals. The first one is the default. */
export const animalStyles = [
  { id: "natural", name: { en: "Natural", de: "Natürlich" } },
  { id: "paper", name: { en: "Paper", de: "Papier" } },
  { id: "knitted", name: { en: "Knitted", de: "Gestrickt" } },
  { id: "storybook", name: { en: "Storybook", de: "Bilderbuch" } },
] as const;

export type AnimalStyleId = (typeof animalStyles)[number]["id"];

export const defaultAnimalStyle: AnimalStyleId = animalStyles[0].id;

/** Reads a stored or selected value; null when it names no style. */
export function animalStyle(value: string | null): AnimalStyleId | null {
  return animalStyles.find(({ id }) => id === value)?.id ?? null;
}
