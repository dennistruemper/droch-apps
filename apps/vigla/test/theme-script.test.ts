import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { createAppStorage } from "@repo/shared/storage";
import {
  appearanceKeys,
  fonts,
  readCustomTheme,
  resolveAppearance,
  storedPreference,
  themes,
} from "@repo/shared/settings";
import { appDefinition } from "../src/contracts/index.ts";

const html = readFileSync(resolve(import.meta.dirname, "../index.html"), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";

/** A storage with the given entries, as `localStorage` holds them. */
function storageWith(entries: Record<string, string>) {
  const values = new Map(Object.entries(entries));

  return {
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  } satisfies Storage;
}

/** Runs the inline script against a fake document and reports what it set. */
function runScript(storage: Storage, dark: boolean) {
  const properties = new Map<string, string>();
  const dataset: Record<string, string> = { theme: "paper" };

  const style = {
    colorScheme: "",
    setProperty: (name: string, value: string) => void properties.set(name, value),
  };

  runInNewContext(script, {
    document: { documentElement: { dataset, style } },
    localStorage: storage,
    window: { matchMedia: () => ({ matches: dark }) },
  });

  return {
    theme: dataset.theme,
    properties: properties.size ? Object.fromEntries(properties) : null,
    colorScheme: style.colorScheme || null,
  };
}

/** What the shared settings apply once the app starts, for the same storage. */
function runShared(storage: Storage, dark: boolean) {
  const preferences = createAppStorage(appDefinition.id, storage);
  const palette = readCustomTheme(preferences.get(appearanceKeys.customTheme));

  const preference = storedPreference(
    preferences.get(appearanceKeys.theme),
    palette,
    appDefinition.themes,
  );

  return resolveAppearance(
    preference,
    // Without a valid palette the preference is never "custom", so this is never used.
    palette ?? { background: "#ffffff", foreground: "#111111", font: "sans" },
    appDefinition.themes,
    dark,
  );
}

const palettes = [
  ...fonts.map((font) =>
    JSON.stringify({ background: "#1a1b2c", foreground: "#f0e6d2", font: font.value }),
  ),
  JSON.stringify({ background: "#FDFDFD", foreground: "#000000", font: "mono" }),
  // Mid greys on both sides of the light/dark colour-scheme threshold.
  ...["#757575", "#767676", "#777777", "#7a7a7a", "#808080"].map((background) =>
    JSON.stringify({ background, foreground: "#000000", font: "sans" }),
  ),
  JSON.stringify({ background: "#fafafa", foreground: "#222222", font: "comic" }),
  JSON.stringify({ background: "#fafafa", foreground: "#222222" }),
  JSON.stringify({ background: "#fff", foreground: "#222222", font: "sans" }),
  JSON.stringify({ background: ["#ffffff"], foreground: "#222222" }),
  JSON.stringify({ foreground: "#222222" }),
  "not json",
  "null",
  "42",
];

const savedThemes = [null, ...themes.map((theme) => theme.value), "neon"];

describe("the theme script before the first paint", () => {
  it("applies what the shared settings apply, for every stored theme and palette", () => {
    const cases = savedThemes.flatMap((theme) =>
      [null, ...palettes].flatMap((palette) =>
        [false, true].map((dark) => ({ theme, palette, dark })),
      ),
    );

    for (const { theme, palette, dark } of cases) {
      const storage = storageWith({});
      const preferences = createAppStorage(appDefinition.id, storage);

      if (theme !== null) preferences.set(appearanceKeys.theme, theme);

      if (palette !== null) preferences.set(appearanceKeys.customTheme, palette);

      // The stored values ride along so a failure names its case.
      const stored = { saved: theme, palette, dark };

      expect({ stored, ...runScript(storage, dark) }).toEqual({
        stored,
        ...runShared(storage, dark),
      });
    }
  });

  it("falls back to the dark default for a broken custom palette in dark mode", () => {
    const storage = storageWith({});
    createAppStorage(appDefinition.id, storage).set(appearanceKeys.theme, "custom");

    expect(runScript(storage, true).theme).toBe(appDefinition.themes.dark);
  });

  it("leaves the theme to the app when storage cannot be read", () => {
    const storage = {
      ...storageWith({}),
      getItem: () => {
        throw new Error("blocked");
      },
    };

    expect(runScript(storage, true).theme).toBe("paper");
  });
});
