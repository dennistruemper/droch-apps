import { newFarm, readOn, writeSave } from "../../apps/fiber-empire/src/domain/index.ts";
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page, type TestInfo } from "@playwright/test";
import { randomInt, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { contentSecurityPolicyFixtures, type CspViolations } from "../content-security-policy.ts";

const test = base.extend<{ cspViolations: CspViolations }>(contentSecurityPolicyFixtures);

/** Labels of neighbouring buttons that touch although no layout joined them on purpose. */
function touchingButtons(page: Page) {
  return page.evaluate(() => {
    const button =
      "button, [type='submit'], [type='button'], [type='reset'], [role='button']:not(svg *)";

    return [...document.querySelectorAll<HTMLElement>(button)].flatMap((first) => {
      const second = first.nextElementSibling;

      if (!(second instanceof HTMLElement) || !second.matches(button)) return [];

      if (!first.checkVisibility() || !second.checkVisibility()) return [];

      // Boards, tabs and segmented controls choose a grid or flex layout themselves.
      if (getComputedStyle(first.parentElement!).display !== "block") return [];

      const a = first.getBoundingClientRect();
      const b = second.getBoundingClientRect();
      const sameLine = b.top < a.bottom && a.top < b.bottom;

      return sameLine && b.left - a.right < 4
        ? [`${first.textContent.trim()} | ${second.textContent.trim()}`]
        : [];
    });
  });
}

async function scan(page: Page, info: TestInfo, state: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  expect.soft(await touchingButtons(page), `${state}: touching buttons`).toEqual([]);

  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();

  const path = info.outputPath(`${state}.json`);
  await writeFile(path, JSON.stringify({ state, profile: info.project.name, ...result }, null, 2));
  await info.attach(state, { path, contentType: "application/json" });

  if (result.violations.length > 0) {
    await info.attach(`${state}-screenshot`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  }

  expect
    .soft(
      result.violations.map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.map((node) => node.target),
      })),
      state,
    )
    .toEqual([]);
}

for (const route of [
  "/",
  "/poker/",
  "/vortoj/",
  "/kunludo/",
  "/schlezaz/",
  "/enigmo/",
  "/avantago/",
  "/vigla/",
  "/fiber-empire/",
  "/datenschutz/",
  "/nombroj/",
]) {
  test(`entry ${route}`, async ({ page }, info) => {
    await page.goto(route);
    await expect(page.locator("h1")).toBeVisible();
    await scan(page, info, "entry");
  });
}

test("shared sign-in form asking for the code", async ({ page }, info) => {
  await page.goto("/nombroj/");
  await page.getByLabel("Email address", { exact: true }).fill(`${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Change email", exact: true })).toBeVisible();
  await scan(page, info, "sign-in-code");
});

test("Avantaĝo calculated plan, invalid rating and expanded rules", async ({ page }, info) => {
  await page.goto("/avantago/");
  await page.getByLabel("Live-PZ A", { exact: true }).fill("1200");
  await page.getByLabel("Live-PZ X", { exact: true }).fill("1500");
  await expect(page.locator(".game").first()).toContainText("3 : 0");
  await page.getByLabel("Live-PZ B", { exact: true }).fill("abc");
  await page.getByText("Vorgabetabelle & Spielregeln", { exact: true }).click();
  await scan(page, info, "calculated-plan-and-rules");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
  await scan(page, info, "calculator-settings");
});

test("Fiber Empire sections and settings", async ({ page }, info) => {
  // Late in the story every section has all its controls.
  const farm = { ...readOn(newFarm()), step: "home", buttons: 60 };
  await page.goto("/fiber-empire/missing.txt");
  await page.evaluate(
    (saved) => localStorage.setItem("droch:fiber-empire:game", saved),
    JSON.stringify(writeSave(farm, Date.now())),
  );
  await page.goto("/fiber-empire/");
  // Without a graphics card the first picture of the farm takes a while.
  await expect(page.locator(".farm")).toHaveAttribute("data-farm", "ready", { timeout: 15_000 });
  const sections = page.getByRole("navigation", { name: "Farm book" });

  for (const section of ["Story", "Animals", "Garden", "Craft", "Market", "Book"]) {
    await sections.getByRole("button", { name: section }).click();
    await expect(page.getByRole("region", { name: section, exact: true })).toBeVisible();
    await scan(page, info, `fiber-empire-${section.toLowerCase()}`);
  }

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
  await scan(page, info, "fiber-empire-settings");
});

test("Nombroj statistics", async ({ page }, info) => {
  test.skip(
    process.env.TEST_AUTH_MODE !== "local",
    "Requires disposable local auth with the Nombroj test account",
  );
  await page.goto("/nombroj/");
  // A new administrator each time: the profiles would use up each other's sign-in codes.
  await page
    .getByLabel("Email address")
    .fill(`nombroj.owner.${randomInt(1_000_000, 1_000_000_000)}@droch.dev`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Account display name", { exact: true }).fill("Administrator");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await page.getByRole("button", { name: "All apps" }).click();
  await expect(page.getByRole("img", { name: /^Visitors / })).toBeVisible();
  await scan(page, info, "statistics");

  for (const app of ["kunludo", "vortoj"]) {
    const answered = page.waitForResponse(
      (response) => response.url().includes(`/api/${app}/`) && response.ok(),
    );

    await page.goto(`/${app}/`);
    await answered;
  }

  await page.goto("/nombroj/across/");
  await expect(page.getByRole("button", { name: /^Kunludo \d/ })).toBeVisible();
  await scan(page, info, "across-apps");
  await page.getByRole("link", { name: "Objections" }).click();
  await expect(page.getByRole("button", { name: "Stop counting" })).toBeVisible();
  await scan(page, info, "objections");
});

test("Poker room and shared settings", async ({ page }, info) => {
  await page.goto("/poker/");
  await page.getByLabel("Room name").fill("Accessibility audit");
  await page.getByLabel("Your name").fill("Audit player");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.getByText("Live updates connected")).toBeVisible();
  await scan(page, info, "room");
  await page.getByRole("button", { name: "Vote 8", exact: true }).click();
  await page.getByRole("button", { name: "Reveal votes", exact: true }).click();
  await expect(page.getByText("Votes revealed", { exact: true })).toBeVisible();
  await scan(page, info, "revealed");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await scan(page, info, "settings");
  await page.getByLabel("Your theme").selectOption("custom");
  await expect(page.getByRole("group", { name: "Custom theme" })).toBeVisible();
  await scan(page, info, "custom-theme");
});

test("SchleZaZ filled options and generated result", async ({ page }, info) => {
  await page.goto("/schlezaz/");
  await page.getByRole("textbox", { name: "Option 1", exact: true }).fill("Pizza");
  await page.getByRole("textbox", { name: "Option 2", exact: true }).fill("Pasta");
  await scan(page, info, "filled-options");
  await page.getByRole("button", { name: "JETZT GENERIEREN!" }).click();
  await expect(page.locator(".result-value")).toBeVisible({ timeout: 15_000 });
  await scan(page, info, "generated-result");
});

test("Enigmo puzzle", async ({ page }, info) => {
  await page.goto("/enigmo/?code=YMIR");
  await expect(page.locator('input[name="trek"]').first()).toBeVisible();
  await scan(page, info, "puzzle");
});

test("Kunludo account, team forms and calendar selection", async ({ page }, info) => {
  test.skip(
    process.env.TEST_AUTH_MODE !== "local",
    "Requires disposable local auth with no mail delivery",
  );
  await page.goto("/kunludo/");
  await page.getByLabel("E-Mail", { exact: true }).fill(`${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Anmeldecode senden", exact: true }).click();
  await expect(page.getByLabel("Anmeldecode", { exact: true })).toBeVisible();
  await scan(page, info, "sign-in-code");
  await page.getByLabel("Anmeldecode", { exact: true }).fill("9999");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(page.getByLabel("Anzeigename", { exact: true })).toBeVisible();
  await scan(page, info, "account-name");
  await page.getByLabel("Anzeigename", { exact: true }).fill("Audit player");
  await page.getByRole("button", { name: "Konto erstellen", exact: true }).click();
  await expect(page.getByRole("group", { name: "Ansicht", exact: true })).toBeVisible();
  await scan(page, info, "empty-account");
  await page.getByRole("button", { name: "Team erstellen", exact: true }).click();
  const form = page.getByRole("region", { name: "Team erstellen", exact: true });
  await expect(form).toBeVisible();
  await scan(page, info, "create-team");
  await form.getByLabel("Teamname", { exact: true }).fill("Audit team");
  await form.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(form).toBeHidden();
  await page
    .getByRole("group", { name: "Ansicht", exact: true })
    .getByRole("button", { name: "Teams", exact: true })
    .click();
  await expect(page.getByTestId("team-card")).toBeVisible();
  await scan(page, info, "teams");
  await page.getByRole("button", { name: "Kalender importieren", exact: true }).click();
  await page
    .getByLabel("iCalendar-Datei (.ics)", { exact: true })
    .setInputFiles(resolve("e2e/fixtures/rendsburger-tsv-3.ics"));
  await expect(
    page.getByRole("region", { name: "Kalender importieren", exact: true }),
  ).toContainText("20 Spiele gefunden");
  await scan(page, info, "calendar-selection");
});

async function signIn(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Account display name", { exact: true }).fill("Audit player");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.getByText("Account: Audit player", { exact: true })).toBeVisible();
}

test("Vortoj editor, waiting room and active board", async ({ page, browser }, info) => {
  test.skip(
    process.env.TEST_AUTH_MODE !== "local",
    "Requires disposable local auth with no mail delivery",
  );
  await signIn(page, "/vortoj/");
  await scan(page, info, "lobby");
  await page.getByRole("button", { name: "Open tile editor" }).click();
  await expect(page.getByLabel("Tile set name")).toBeVisible();
  await scan(page, info, "tile-editor");
  await page.getByLabel("Room name").fill("Audit room");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.getByLabel("Room invitation")).toBeVisible();
  await scan(page, info, "waiting-room");
  const invitation = await page.getByLabel("Room invitation").inputValue();
  const guestContext = await browser.newContext();

  try {
    const guest = await guestContext.newPage();
    await signIn(guest, invitation);
    await guest.getByRole("button", { name: "Join room", exact: true }).click();
    await expect(page.getByRole("button", { name: "Start game" })).toBeEnabled();
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page.getByRole("heading", { name: "Your tiles" })).toBeVisible();
    await scan(page, info, "active-board");
  } finally {
    await guestContext.close();
  }
});

test("Vigla home, goal sheet, test day and goal detail", async ({ page }, info) => {
  test.skip(
    process.env.TEST_AUTH_MODE !== "local",
    "Requires disposable local auth with no mail delivery",
  );
  await page.goto("/vigla/");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Account display name", { exact: true }).fill("Audit player");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await page.getByRole("button", { name: "Set targets" }).click();
  await page.getByRole("button", { name: "Set target: Max hang" }).click();
  await page.getByLabel(/^Target \(/).fill("60");
  await scan(page, info, "goal-sheet");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("Discard your changes?")).toBeVisible();
  await scan(page, info, "sheet-discard-question");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Set target", exact: true }).click();
  // The confirmation fades in; a scan during the fade measures a half-transparent toast.
  await expect(page.locator(".vigla .toast.show")).toHaveCSS("opacity", "1");
  await scan(page, info, "manage");
  await page.getByRole("switch", { name: "Weekly email" }).click();
  await expect(page.getByRole("button", { name: "Send now" })).toBeVisible();
  await expect(page.locator(".vigla .toast.show")).toHaveCSS("opacity", "1");
  await scan(page, info, "manage-weekly-email");
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: "Start test day…" }).click();
  await expect(page.getByRole("button", { name: "Start now" })).toBeVisible();
  await scan(page, info, "today");
  await page.getByRole("button", { name: "Start now" }).click();
  await scan(page, info, "test-day-stopwatch");
  await page.getByRole("button", { name: "Enter time" }).click();
  await page.getByLabel("Result in seconds").fill("40");
  await scan(page, info, "test-day");
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "1. Max hang" }).click();
  await scan(page, info, "test-day-review");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Complete test day" }).click();
  await page.goto("/vigla/goal/preset:max-hang");
  await expect(page.getByRole("button", { name: /^Correct .* result$/ })).toBeVisible();
  await scan(page, info, "goal-detail");
  await page.getByRole("link", { name: "Training" }).click();
  await scan(page, info, "training");
  await page.getByRole("button", { name: "Exercises" }).click();
  await scan(page, info, "training-exercises");
  await page.getByRole("button", { name: /^Push-ups Needs/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "+ Add requirement" }).click();
  await scan(page, info, "exercise-sheet");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Sessions" }).click();
  await page.goto("/vigla/training/log");
  await page
    .getByRole("group", { name: "Session focus" })
    .getByRole("button", { name: "Hang" })
    .click();
  await scan(page, info, "session-start");
  await page.getByRole("button", { name: "Start session" }).click();
  await expect(page.getByRole("heading", { name: "Today I have…" })).toBeVisible();
  await scan(page, info, "session-first-set");
  await page.getByRole("button", { name: "Exercise: Choose exercise" }).click();
  await expect(page.getByRole("dialog", { name: "Choose exercise" })).toBeVisible();
  await page.getByLabel("Search").fill("push");
  await scan(page, info, "exercise-picker");
  await page.getByLabel("Search").fill("dead hang");
  await page.getByRole("button", { name: /^Dead hang .*seconds$/ }).click();
  await page.getByRole("button", { name: "Start stopwatch" }).click();
  await scan(page, info, "session-set-stopwatch");
  // Past the lead-in, if the scan was quicker than it.
  const startNow = page.getByRole("button", { name: "Start now stopwatch" });

  if (await startNow.isVisible()) await startNow.click();
  await page.getByRole("button", { name: "Stop stopwatch" }).click();
  await page.getByLabel("Seconds", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByText("Set 1 saved")).toBeVisible();
  await page.getByText(/^Focus: Hang · /).click();
  await expect(page.getByRole("group", { name: "Session focus" })).toBeVisible();
  await scan(page, info, "session-running");
  await page.getByText("More · effort, note").click();
  await page.getByRole("group", { name: "Effort" }).getByRole("button", { name: "hard" }).click();
  await scan(page, info, "session-set-effort");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByRole("button", { name: "Save set and finish" })).toBeVisible();
  await scan(page, info, "session-finish-question");
  await page.getByRole("button", { name: "Discard set and finish" }).click();
  await page.getByRole("link", { name: /show sets$/ }).click();
  await page.getByRole("button", { name: "+ Add set" }).click();
  await scan(page, info, "session-detail");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /^1\. Dead hang/ }).click();
  await page.getByRole("button", { name: "Void set…" }).click();
  await scan(page, info, "set-sheet");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Log past session" }).click();
  await scan(page, info, "past-session");
  await page.getByRole("link", { name: "Manage", exact: true }).click();
  await page.getByRole("button", { name: "+ Add equipment" }).click();
  await page.getByRole("combobox", { name: "Kind" }).selectOption("kettlebell");
  await scan(page, info, "equipment-sheet");
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("link", { name: "Manage", exact: true }).click();
  await page.getByRole("button", { name: "Open sync details" }).click();
  await scan(page, info, "sync-sheet");
});
