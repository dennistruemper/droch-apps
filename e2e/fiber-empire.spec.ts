import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";

const saveKey = "droch:fiber-empire:game";

const save = (game: { fiber: number; stitches?: number }) =>
  JSON.stringify({
    version: 1,
    game: {
      stitches: 0,
      producers: {
        sheep: 0,
        alpaca: 0,
        "spinning-wheel": 0,
        "yarn-shop": 0,
        "fiber-farm": 0,
        "fiber-mill": 0,
      },
      projects: { "granny-square": 0, scarf: 0, beanie: 0, sweater: 0, blanket: 0, tapestry: 0 },
      upgrades: [],
      achievements: [],
      totalFiber: 0,
      totalStitches: 0,
      clicks: 0,
      ...game,
    },
  });

/** Stores a value once, so a later reload keeps what the game saved itself. */
async function openWith(page: Page, value: string) {
  await page.goto("/fiber-empire/missing.txt");
  await page.evaluate(([key, saved]) => localStorage.setItem(key!, saved!), [saveKey, value]);
  await page.goto("/fiber-empire/");
}

const farm = (page: Page) => page.locator(".farm");
const gather = (page: Page) => page.getByRole("button", { name: /^Gather fiber/ });

const stat = (page: Page, name: string) =>
  page.locator(".stats div").filter({ hasText: name }).locator("dd");

test("clicking the 3D yarn ball gathers fiber and turning the farm does not", async ({ page }) => {
  await page.goto("/fiber-empire/");
  await expect(farm(page)).toHaveAttribute("data-farm", "ready");
  await page.getByRole("button", { name: "Progress", exact: true }).click();

  const box = (await farm(page).boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.click(center.x, center.y);
  await expect(stat(page, "Clicks")).toHaveText("1");
  await expect(page.getByRole("status")).toContainText("First Fiber");

  await page.mouse.move(box.x + 60, center.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, center.y, { steps: 4 });
  await page.mouse.up();
  await gather(page).click();
  await expect(stat(page, "Clicks")).toHaveText("2");
});

test("fiber buys a sheep once and the farm survives a reload", async ({ page }) => {
  await openWith(page, save({ fiber: 14 }));
  const sheep = page.getByRole("button", { name: /^Sheep/ });
  await expect(sheep).toHaveAttribute("aria-disabled", "true");
  // Playwright refuses to click a disabled control; the key press reaches the game.
  await sheep.press("Enter");
  await expect(sheep).not.toContainText("×1");

  await gather(page).click();
  await expect(sheep).toHaveAttribute("aria-disabled", "false");
  await sheep.click();
  await expect(sheep).toContainText("×1");
  await expect(sheep).toHaveAttribute("aria-disabled", "true");

  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), saveKey), { timeout: 10_000 })
    .toContain('"sheep":1');
  await page.reload();
  await expect(sheep).toContainText("×1");
});

test("reset asks first and then starts over", async ({ page }) => {
  await openWith(page, save({ fiber: 500 }));
  const sheep = page.getByRole("button", { name: /^Sheep/ });
  await sheep.click();
  await expect(sheep).toContainText("×1");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const reset = page.getByRole("button", { name: "Reset game" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await reset.click();
  await expect(sheep).toContainText("×1");
  page.once("dialog", (dialog) => dialog.accept());
  await reset.click();
  await expect(sheep).not.toContainText("×1");
});

test("a damaged save starts a new game with a warning", async ({ page }) => {
  await openWith(page, save({ fiber: -5 }));
  await expect(page.getByRole("alert")).toContainText("couldn't be loaded");
  await gather(page).click();
  await page.getByRole("button", { name: "Progress", exact: true }).click();
  await expect(stat(page, "Clicks")).toHaveText("1");
});

test("the game stays playable without WebGL and without storage", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
    Storage.prototype.setItem = () => {
      throw new DOMException("Blocked", "QuotaExceededError");
    };
  });
  await page.goto("/fiber-empire/");
  await expect(farm(page)).toHaveAttribute("data-farm", "unavailable");
  await expect(farm(page)).toContainText("needs WebGL");
  await gather(page).click();
  await expect(page.locator(".resource").first()).toContainText("1");
  await expect(page.getByRole("alert")).toContainText("can't be saved", { timeout: 10_000 });
});

test("the page never scrolls and all shop sections stay in one row", async ({ page }) => {
  await openWith(page, save({ fiber: 123_456, stitches: 1e10 }));

  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [740, 360],
    // iPhone Duo: folded, open upright and open sideways below browser bars.
    [466, 560],
    [669, 840],
    [951, 580],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(gather(page)).toBeInViewport({ ratio: 1 });

    await expect
      .poll(() =>
        page.evaluate(() => {
          const canvas = document.querySelector(".farm canvas")?.getBoundingClientRect();
          const view = document.querySelector(".farm")?.getBoundingClientRect();

          return canvas && view ? [canvas.width - view.width, canvas.height - view.height] : null;
        }),
      )
      .toEqual([0, 0]);

    const layout = await page.evaluate(() => ({
      right: document.documentElement.scrollWidth - innerWidth,
      bottom: document.documentElement.scrollHeight - innerHeight,
      rows: new Set(
        [...document.querySelectorAll(".sections button")].map(
          (button) => button.getBoundingClientRect().top,
        ),
      ).size,
      clipped: [...document.querySelectorAll(".sections button")].filter(
        (button) => button.getBoundingClientRect().right > innerWidth + 0.5,
      ).length,
    }));

    expect(layout, `${width}×${height}`).toEqual({ right: 0, bottom: 0, rows: 1, clipped: 0 });
  }
});
