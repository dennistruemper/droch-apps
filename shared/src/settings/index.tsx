import {
  createSignal,
  createContext,
  useContext,
  onSettled,
  For,
  Show,
  type Element,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { createAppStorage } from "../storage/index.ts";

/** Fonts of the custom theme. */
export const fonts = [
  {
    value: "sans",
    label: "System sans-serif",
    stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  {
    value: "serif",
    label: "Serif",
    stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  },
  {
    value: "mono",
    label: "Monospace",
    stack: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace',
  },
] as const;

type Font = (typeof fonts)[number]["value"];

export type CustomTheme = { background: string; foreground: string; font: Font };

const defaultCustomTheme: CustomTheme = {
  background: "#ffffff",
  foreground: "#111111",
  font: "sans",
};

const validColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);

/** The stored custom palette, or null when it is missing or malformed. */
export function readCustomTheme(value: string | null): CustomTheme | null {
  try {
    const data: unknown = JSON.parse(value ?? "null");

    if (
      data &&
      typeof data === "object" &&
      "background" in data &&
      "foreground" in data &&
      validColor(data.background) &&
      validColor(data.foreground)
    )
      return {
        background: data.background,
        foreground: data.foreground,
        font: fonts.find((choice) => "font" in data && choice.value === data.font)?.value ?? "sans",
      };
  } catch {
    /* Ignore malformed browser preferences. */
  }

  return null;
}

function nativeScheme(background: string) {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(background.slice(offset, offset + 2), 16) / 255;

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  const luminance = channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;

  return luminance < 0.179 ? "dark" : "light";
}

/** Theme choices; "system" follows the app defaults. */
export const themes = [
  { value: "system", label: "System" },
  { value: "paper", label: "Paper" },
  { value: "antique-paper", label: "Antique paper" },
  { value: "ink", label: "Ink" },
  { value: "gamegirl", label: "Gamegirl" },
  { value: "ocean", label: "Ocean" },
  { value: "custom", label: "Custom" },
] as const;

export type ThemeDefaults = { light: string; dark: string };

/** The stored preference keys, read through `createAppStorage(appId, localStorage)`. */
export const appearanceKeys = { theme: "theme", customTheme: "custom-theme" } as const;

/**
 * The preference a stored theme selects: a known theme or one of the app's defaults,
 * otherwise "system". "custom" without a valid stored palette is "system" too, so a
 * broken palette never shows a light default in dark mode.
 */
export function storedPreference(
  saved: string | null,
  palette: CustomTheme | null,
  defaults: ThemeDefaults,
) {
  if (saved === "custom") return palette ? saved : "system";

  return themes.some((choice) => choice.value === saved) ||
    saved === defaults.light ||
    saved === defaults.dark
    ? saved!
    : "system";
}

/** What a preference sets on the document element. */
export type Appearance = {
  theme: string;
  /** Inline custom properties, only for the custom theme. */
  properties: { "--color-bg": string; "--color-fg": string; "--font-body": string } | null;
  colorScheme: "light" | "dark" | null;
};

export function resolveAppearance(
  preference: string,
  palette: CustomTheme,
  defaults: ThemeDefaults,
  dark: boolean,
): Appearance {
  const theme = preference === "system" ? defaults[dark ? "dark" : "light"] : preference;

  if (theme !== "custom") return { theme, properties: null, colorScheme: null };

  return {
    theme,
    properties: {
      "--color-bg": palette.background,
      "--color-fg": palette.foreground,
      "--font-body": fonts.find((choice) => choice.value === palette.font)!.stack,
    },
    colorScheme: nativeScheme(palette.background),
  };
}

const AppearanceContext = createContext<{
  theme: () => string;
  customTheme: () => CustomTheme;
  chooseTheme: (next: string) => void;
  saveCustomTheme: (next: CustomTheme) => void;
}>();

export function AppAppearance(props: {
  appId: string;
  defaults: ThemeDefaults;
  children?: Element;
}) {
  function readPreference(key: string) {
    try {
      return createAppStorage(props.appId, localStorage).get(key);
    } catch {
      return null;
    }
  }

  function writePreference(key: string, value: string) {
    try {
      createAppStorage(props.appId, localStorage).set(key, value);
    } catch {
      // Keep appearance changes usable for this page when browser storage is unavailable.
    }
  }

  let savedCustomTheme = readCustomTheme(readPreference(appearanceKeys.customTheme));
  const [customTheme, setCustomTheme] = createSignal(savedCustomTheme ?? defaultCustomTheme);
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  let selected = storedPreference(
    readPreference(appearanceKeys.theme),
    savedCustomTheme,
    props.defaults,
  );

  const [theme, setTheme] = createSignal(selected);
  const root = document.documentElement;

  function applyTheme(preference: string, palette = savedCustomTheme ?? defaultCustomTheme) {
    const next = resolveAppearance(preference, palette, props.defaults, media.matches);

    root.dataset.theme = next.theme;

    if (next.properties) {
      for (const [property, value] of Object.entries(next.properties))
        root.style.setProperty(property, value);
      root.style.colorScheme = next.colorScheme ?? "";
    } else {
      root.style.removeProperty("--color-bg");
      root.style.removeProperty("--color-fg");
      root.style.removeProperty("--font-body");
      root.style.removeProperty("color-scheme");
    }
  }

  function saveCustomTheme(next: CustomTheme) {
    savedCustomTheme = next;
    setCustomTheme(next);
    writePreference(appearanceKeys.customTheme, JSON.stringify(next));
    applyTheme("custom", next);
  }

  function chooseTheme(next: string) {
    if (next === "custom" && !savedCustomTheme) {
      const style = getComputedStyle(root);

      // Production CSS minification shortens hex colors; color inputs need six digits.
      const presetColor = (property: string) =>
        style
          .getPropertyValue(property)
          .trim()
          .replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, "#$1$1$2$2$3$3");

      const background = presetColor("--color-bg");
      const foreground = presetColor("--color-fg");
      const currentFont = style.fontFamily;

      const font: Font = currentFont.includes("monospace")
        ? "mono"
        : currentFont.includes("serif") && !currentFont.includes("sans-serif")
          ? "serif"
          : "sans";

      saveCustomTheme(
        validColor(background) && validColor(foreground)
          ? { background, foreground, font }
          : defaultCustomTheme,
      );
    }

    selected = next;
    setTheme(next);
    writePreference(appearanceKeys.theme, next);
    applyTheme(next);
  }

  applyTheme(selected);
  onSettled(() => {
    const changed = () => {
      if (selected === "system") applyTheme("system");
    };

    media.addEventListener("change", changed);
    changed();

    return () => media.removeEventListener("change", changed);
  });

  return (
    <AppearanceContext value={{ theme, customTheme, chooseTheme, saveCustomTheme }}>
      {props.children}
    </AppearanceContext>
  );
}

/** The shared privacy policy, served by the backend. */
export function PrivacyLink() {
  return (
    <a href="/datenschutz/" lang="de" data-privacy-link>
      Datenschutz
    </a>
  );
}

export function AppSettings(props: {
  appId: string;
  children?: Element;
  trigger?: (open: () => void) => JSX.Element;
}) {
  const { theme, customTheme, chooseTheme, saveCustomTheme } = useContext(AppearanceContext);
  let dialog: HTMLDialogElement | undefined;
  const headingId = `${props.appId}-settings-title`;
  const themeId = `${props.appId}-theme`;

  return (
    <>
      {props.trigger ? (
        props.trigger(() => dialog?.showModal())
      ) : (
        <button type="button" onClick={() => dialog?.showModal()}>
          Settings
        </button>
      )}
      <dialog
        data-app-settings
        aria-labelledby={headingId}
        ref={(element) => {
          dialog = element;
        }}
      >
        <section>
          {/* showModal() would focus the first select, and iOS opens the picker of a select focused by a tap. */}
          <h2 id={headingId} tabindex="-1" autofocus>
            Settings
          </h2>
          <section>
            <label for={themeId}>Your theme</label>
            <select
              id={themeId}
              value={theme()}
              onChange={(event) => chooseTheme(event.currentTarget.value)}
            >
              <For each={themes}>
                {(choice) => <option value={choice.value}>{choice.label}</option>}
              </For>
            </select>
          </section>
          <Show when={theme() === "custom"}>
            <fieldset data-custom-theme>
              <legend>Custom theme</legend>
              <label for={`${props.appId}-background`}>Background color</label>
              <input
                id={`${props.appId}-background`}
                type="color"
                value={customTheme().background}
                onInput={(event) =>
                  saveCustomTheme({ ...customTheme(), background: event.currentTarget.value })
                }
              />
              <label for={`${props.appId}-foreground`}>Text and border color</label>
              <input
                id={`${props.appId}-foreground`}
                type="color"
                value={customTheme().foreground}
                onInput={(event) =>
                  saveCustomTheme({ ...customTheme(), foreground: event.currentTarget.value })
                }
              />
              <label for={`${props.appId}-font`}>Font</label>
              <select
                id={`${props.appId}-font`}
                value={customTheme().font}
                onChange={(event) => {
                  const font = fonts.find((choice) => choice.value === event.currentTarget.value);

                  if (font) saveCustomTheme({ ...customTheme(), font: font.value });
                }}
              >
                <For each={fonts}>{(font) => <option value={font.value}>{font.label}</option>}</For>
              </select>
              <small>
                Changes preview immediately and are saved for this app. Buttons use the same two
                colors.
              </small>
              <button type="button" onClick={() => chooseTheme("system")}>
                Use app default
              </button>
            </fieldset>
          </Show>
          {props.children}
          <button type="button" onClick={() => dialog?.close()}>
            Close settings
          </button>
          <small>
            <PrivacyLink />
          </small>
        </section>
      </dialog>
    </>
  );
}
