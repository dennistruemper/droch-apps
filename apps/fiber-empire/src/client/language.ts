import { createContext, useContext } from "solid-js";
import type { Language, Localized } from "../domain/index.ts";

/** The language in use. It can change while the game runs. */
export const LanguageContext = createContext<() => Language>();

/** Returns a function that shows a text in the language in use. */
export function useText() {
  const language = useContext(LanguageContext);

  return (text: Localized) => text[language()];
}
