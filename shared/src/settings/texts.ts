/** The words of the settings dialog. Apps get English unless they ask for another language. */
const english = {
  settings: "Settings",
  theme: "Your theme",
  themes: {
    system: "System",
    paper: "Paper",
    "antique-paper": "Antique paper",
    ink: "Ink",
    gamegirl: "Gamegirl",
    ocean: "Ocean",
    custom: "Custom",
  },
  customTheme: "Custom theme",
  background: "Background color",
  foreground: "Text and border color",
  font: "Font",
  fonts: { sans: "System sans-serif", serif: "Serif", mono: "Monospace" },
  customHint:
    "Changes preview immediately and are saved for this app. Buttons use the same two colors.",
  useDefault: "Use app default",
  close: "Close settings",
};

const german: typeof english = {
  settings: "Einstellungen",
  theme: "Dein Design",
  themes: {
    system: "System",
    paper: "Papier",
    "antique-paper": "Altes Papier",
    ink: "Tinte",
    gamegirl: "Gamegirl",
    ocean: "Ozean",
    custom: "Eigenes",
  },
  customTheme: "Eigenes Design",
  background: "Hintergrundfarbe",
  foreground: "Text- und Rahmenfarbe",
  font: "Schrift",
  fonts: { sans: "Serifenlos (System)", serif: "Mit Serifen", mono: "Feste Breite" },
  customHint:
    "Änderungen sind sofort sichtbar und werden für diese App gespeichert. Schaltflächen nutzen dieselben zwei Farben.",
  useDefault: "Standard der App verwenden",
  close: "Einstellungen schließen",
};

export const settingsTexts = { en: english, de: german };

export type SettingsLanguage = keyof typeof settingsTexts;
