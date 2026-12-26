/** The looks a player can give the animals. The first one is the default. */
export const animalStyles = [
  { id: "paper", name: "Paper" },
  { id: "natural", name: "Natural" },
  { id: "knitted", name: "Knitted" },
  { id: "storybook", name: "Storybook" },
] as const;

export type AnimalStyleId = (typeof animalStyles)[number]["id"];

/** Reads a stored or selected value; anything unknown is the default style. */
export function animalStyle(value: string | null): AnimalStyleId {
  return animalStyles.find(({ id }) => id === value)?.id ?? animalStyles[0].id;
}
