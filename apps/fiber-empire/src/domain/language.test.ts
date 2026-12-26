import { expect, test } from "vitest";
import { amount, chapters, language, localeLanguage, story } from "./index.ts";
import { letterTemplates } from "./letters.ts";

test("every German locale gets German and all others English", () => {
  for (const locale of ["de", "de-DE", "de-AT", "de-CH", "DE-at", "de-Latn-CH"])
    expect(localeLanguage(locale)).toBe("de");

  for (const locale of ["en", "en-DE", "fr", "nl", "den", "del-US", ""])
    expect(localeLanguage(locale)).toBe("en");
});

test("only a known language counts as chosen", () => {
  expect(language("de")).toBe("de");
  expect(language("de-AT")).toBeNull();
  expect(language(null)).toBeNull();
});

test("large amounts are grouped the way each language does", () => {
  expect(amount(123_456)).toEqual({ en: "123,456", de: "123.456" });
});

test("German texts use German quotation marks", () => {
  const written = JSON.stringify([chapters, story, letterTemplates], (key, value: unknown) =>
    key === "en" ? undefined : value,
  );

  expect(written).toContain("„");
  expect(written).not.toMatch(/”|„[^“]*„|“[^„]*“/);
});
