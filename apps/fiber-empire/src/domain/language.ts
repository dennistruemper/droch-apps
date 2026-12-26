/** The languages of the game. Every text exists in all of them. */
export const languages = [
  { id: "en", name: "English" },
  { id: "de", name: "Deutsch" },
] as const;

export type Language = (typeof languages)[number]["id"];

/** One text in every language, so a missing translation is a type error. */
export type Localized = Readonly<Record<Language, string>>;

/** Reads a stored or selected value; null when it names no language. */
export function language(value: string | null): Language | null {
  return languages.find(({ id }) => id === value)?.id ?? null;
}

/** German for every German locale, such as `de-AT`; English for all others. */
export const localeLanguage = (locale: string): Language =>
  /^de(-|$)/i.test(locale) ? "de" : "en";

const formats = { en: new Intl.NumberFormat("en"), de: new Intl.NumberFormat("de") };

/** Writes a number the way each language does. */
export const amount = (value: number): Localized => ({
  en: formats.en.format(value),
  de: formats.de.format(value),
});

/** Names and symbols that need no translation. */
export const same = (text: string): Localized => ({ en: text, de: text });

/** A name inside a sentence: only German keeps the capital letter of a noun. */
export const inline = ({ en, de }: Localized): Localized => ({ en: en.toLowerCase(), de });
