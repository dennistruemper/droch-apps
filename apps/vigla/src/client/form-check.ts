/** What a form builder returns: the checked value, or the error to show. */
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** A typed number; accepts a decimal comma and a typographic minus. */
export const parseNumber = (text: string) =>
  Number(text.trim().replace(",", ".").replace("−", "-"));
