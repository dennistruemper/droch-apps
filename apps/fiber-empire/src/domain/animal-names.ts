import type { Localized } from "./language.ts";

/** Saves hold the English name of an animal; the German one is only shown. */
const german = {
  Biscuit: "Keks",
  Pebble: "Kiesel",
  Duchess: "Gräfin",
  Earl: "Baron",
  Pepper: "Pfeffer",
  Puff: "Flocke",
  Nettle: "Nessel",
  Thimble: "Fingerhut",
  Bramble: "Distel",
  Professor: "Professor",
  Clementine: "Clementine",
  Button: "Knopf",
  Hazel: "Hasel",
  Crumpet: "Krümel",
  Moss: "Moos",
  Dumpling: "Knödel",
  Juniper: "Wacholder",
  Waffle: "Waffel",
  Olive: "Olive",
  Nutmeg: "Muskat",
  Tweed: "Tweed",
  Marquis: "Marquis",
  Tilda: "Tilda",
  Figaro: "Figaro",
  Saffron: "Safran",
  Ginger: "Ingwer",
  Dandelion: "Pusteblume",
  Bobbin: "Spule",
  Snowdrop: "Schneeglöckchen",
  Marble: "Murmel",
  Pickles: "Gürkchen",
  Domino: "Domino",
} as const;

export type AnimalName = keyof typeof german;

const germanNames: ReadonlyMap<string, string> = new Map(Object.entries(german));

export const animalName = ({ name }: { name: string }): Localized => ({
  en: name,
  de: germanNames.get(name) ?? name,
});
