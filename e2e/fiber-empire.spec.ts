import type { Page } from "@playwright/test";
import { newFarm, readOn, writeSave, type Farm } from "../apps/fiber-empire/src/domain/index.ts";
import { test, expect } from "./fixtures.ts";

const saveKey = "droch:fiber-empire:game";

/** The farm right after the gate opened, with one sheep to shear. */
const opened = (change: Partial<Farm> = {}): Farm => ({ ...readOn(newFarm()), ...change });

/** Stores a value once, so a later reload keeps what the game saved itself. */
async function openWith(page: Page, value: unknown) {
  await page.goto("/fiber-empire/missing.txt");
  await page.evaluate(
    ([key, saved]) => localStorage.setItem(key!, saved!),
    [saveKey, JSON.stringify(value)],
  );
  await page.goto("/fiber-empire/");
}

const openFarm = (page: Page, farm: Farm, awaySeconds = 0) =>
  openWith(page, writeSave(farm, Date.now() - awaySeconds * 1000));

// Software rendering in CI takes its time for every pixel of these detailed animals.
test.use({ viewport: { width: 480, height: 480 } });

/** For tests of the panels alone: without a graphics card the farm takes most of the time. */
const withoutFarm = (page: Page) =>
  page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });

const farmView = (page: Page) => page.locator(".farm");

const hand = (page: Page) =>
  page.getByRole("button", { name: /^(Gather loose wool|Lend a hand)$/ });

const section = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Farm book" }).getByRole("button", { name }).click();

const resource = (page: Page, name: string) =>
  page.locator(".resource").filter({ hasText: name }).locator("dd");

const drawn = (page: Page) =>
  expect(farmView(page)).toHaveAttribute("data-farm", "ready", { timeout: 15_000 });

/** Ten presses of loose wool make one wool, so nine are ready for the next to count. */
const almostWool = opened({ fluff: 9 });

test("the story leads from the letter to the first gift", async ({ page }) => {
  await withoutFarm(page);
  await page.goto("/fiber-empire/");
  await expect(page.getByRole("heading", { name: "Chapter 1: The Empty Barn" })).toBeVisible();
  await page.getByRole("button", { name: "Open the gate" }).click();
  await expect(page.getByRole("status")).toContainText("Biscuit has moved in");

  await section(page, "Animals");
  await page.getByRole("button", { name: "Shear, Biscuit" }).click();
  await expect(resource(page, "Wool")).toHaveText("4");
  await expect(page.getByRole("button", { name: "Shear, Biscuit" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  await section(page, "Craft");
  await page.getByRole("button", { name: "Craft scarf" }).click();
  await expect(resource(page, "Wool")).toHaveText("0");
  await expect(page.getByRole("heading", { name: "Workbench 1 of 3" })).toBeVisible();

  // Every press does a second of the 45 seconds of work.
  await hand(page).evaluate((button: HTMLElement) => {
    for (let press = 0; press < 45; press++) button.click();
  });
  await expect(page.getByRole("button", { name: "Gather loose wool" })).toBeVisible();

  await section(page, "Story");
  await page.getByRole("button", { name: "Give to Pim" }).click();
  await expect(page.getByRole("heading", { name: "Word gets around" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Letters" })).toBeVisible();
  await expect(resource(page, "Buttons")).toHaveText("8");
});

test("the yarn ball gathers wool and turning the farm does not", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openFarm(page, opened({ fluff: 8 }));
  await drawn(page);

  const box = (await farmView(page).boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(box.x + 60, center.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, center.y, { steps: 4 });
  await page.mouse.up();
  // The top of the ball shows above the gather button.
  await page.mouse.click(center.x, center.y - 34);
  await expect(farmView(page)).toContainText("9/10");
  await expect(resource(page, "Wool")).toHaveText("0");
  await hand(page).click();
  await expect(resource(page, "Wool")).toHaveText("1");
});

test("coats and crafts go on while the page is closed", async ({ page }) => {
  await withoutFarm(page);
  const start = opened({ step: "neighbours", bench: [{ recipe: "scarf", left: 30 }] });
  const shorn = { ...start, animals: start.animals.map((animal) => ({ ...animal, coat: 0 })) };
  await openFarm(page, shorn, 3600);
  await expect(page.getByRole("status")).toContainText(
    "While you were away, 1 coat has grown back and 1 scarf got finished.",
  );
  await section(page, "Animals");
  await page.getByRole("button", { name: "Shear, Biscuit" }).click();
  await expect(resource(page, "Wool")).toHaveText("4");
});

test("a letter is answered, and the farm survives a reload", async ({ page }) => {
  await withoutFarm(page);
  await openFarm(
    page,
    opened({
      step: "neighbours",
      goods: { ...newFarm().goods, scarf: 1 },
      letters: [{ id: 50, template: "twins-kite" }],
      serial: 60,
    }),
  );
  await page.getByRole("button", { name: "Give · 8 buttons, Jo and Lu" }).click();
  await expect(resource(page, "Buttons")).toHaveText("8");
  await expect(page.getByText("1 of 4", { exact: true })).toBeVisible();
  await page.reload();
  await expect(resource(page, "Buttons")).toHaveText("8");
  await expect(page.getByText("1 of 4", { exact: true })).toBeVisible();
});

test("footprints are found and shy bunnies won over with treats", async ({ page }) => {
  await withoutFarm(page);
  await openFarm(page, opened({ step: "tracks" }));

  for (const place of [
    "Under the trees",
    "On the far side",
    "Beside the yarn ball",
    "Among the flowers",
  ])
    await page.getByRole("button", { name: place }).click();
  await expect(page.getByRole("heading", { name: "A soft place to land" })).toBeVisible();

  const animals = opened().animals.map((animal) => ({
    ...animal,
    name: "Nettle",
    kind: "angora" as const,
    home: false,
  }));

  const thimble = { ...animals[0]!, id: 90, name: "Thimble", home: true, fondness: 3 };
  await openFarm(page, opened({ step: "burrow", animals: [...animals, thimble], serial: 91 }));
  await section(page, "Animals");
  await expect(page.getByRole("button", { name: /^Brush .*Nettle$/ })).toHaveCount(0);
  const treat = page.getByRole("button", { name: "Treat Nettle to clover" });
  await treat.click();
  await treat.click();
  await expect(page.getByRole("status")).toContainText("Nettle trusts you and has moved in");
  await expect(page.getByRole("button", { name: /^Brush .*Nettle$/ })).toBeVisible();
  await section(page, "Story");
  await expect(page.getByRole("heading", { name: "Everybody wants mittens" })).toBeVisible();
});

test("a treat can be chosen for the last animal of a long list", async ({ page }) => {
  await withoutFarm(page);
  await page.setViewportSize({ width: 320, height: 568 });
  const [biscuit] = opened().animals;
  await openFarm(
    page,
    opened({
      animals: Array.from({ length: 12 }, (_, id) => ({ ...biscuit!, id, name: `Sheep ${id}` })),
      serial: 20,
    }),
  );
  await section(page, "Animals");
  const apple = page.getByRole("radio", { name: "Apple" });
  const treat = page.getByRole("button", { name: /^Treat Sheep 11 / });
  await treat.scrollIntoViewIfNeeded();
  await expect(apple).toBeInViewport({ ratio: 1 });
  await apple.check();
  await expect(treat).toBeInViewport({ ratio: 1 });
  await expect(treat).toHaveAccessibleName("Treat Sheep 11 to apple");

  // Going back with the keyboard, no button ends up behind the choice of treats.
  const bar = (await page.locator(".treat-bar").boundingBox())!;
  await treat.focus();

  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("Shift+Tab");
    const button = (await page.locator(":focus").boundingBox())!;
    expect(button.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
});

test("the garden gives dyes for the colours Linnea asks for", async ({ page }) => {
  await withoutFarm(page);
  await openFarm(page, opened({ step: "dye-garden" }));
  await section(page, "Garden");

  for (const plant of ["madder", "weld", "woad"])
    await page.getByRole("button", { name: `Pick, ${plant}` }).click();
  await expect(page.getByRole("button", { name: "Pick, weld" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await section(page, "Story");
  await expect(page.getByRole("heading", { name: "Three pots on the fire" })).toBeVisible();

  const pot = (name: string, dye: string) =>
    page.getByRole("group", { name }).getByRole("radio", { name: dye }).check();

  const show = page.getByRole("button", { name: "Show Linnea" });

  await pot("First pot", "Blue");
  await show.click();
  await expect(page.getByText("“A lovely purple,” says Linnea. “But no.”")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Blue (2)" })).toHaveCount(2);

  for (const [first, second] of [
    ["Blue", "Yellow"],
    ["Red", "Yellow"],
    ["Red", "Blue"],
  ] as const) {
    await pot("First pot", first);
    await pot("Second pot", second);
    await show.click();
  }

  await expect(page.getByRole("heading", { name: "Colour gets out" })).toBeVisible();
});

test("the last panel is made once and Nana comes home", async ({ page }) => {
  await withoutFarm(page);
  const plenty = { wool: 30, alpaca: 30, angora: 30, cashmere: 30, silk: 30 };
  const start = opened({ step: "sixth", fibers: { ...plenty, red: 9, yellow: 9, blue: 9 } });
  await openFarm(page, start);
  await section(page, "Craft");
  const craft = page.getByRole("button", { name: "Craft the sixth panel" });
  await craft.click();
  await expect(craft).toHaveAttribute("aria-disabled", "true");
  await openFarm(page, { ...start, bench: [{ recipe: "sixth-panel", left: 420 }] }, 600);
  await page.getByRole("button", { name: "See who it is" }).click();
  await page.getByRole("button", { name: "Put the kettle on" }).click();
  await expect(page.getByRole("heading", { name: "The farm is yours" })).toBeVisible();
  await section(page, "Book");
  await expect(page.getByRole("heading", { name: "Nana’s tapestry 6 of 6" })).toBeVisible();
});

test("a save of the first version starts the story and keeps its achievements", async ({
  page,
}) => {
  await openWith(page, { version: 1, game: { achievements: ["first-fiber"] } });
  await expect(page.getByRole("button", { name: "Open the gate" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await section(page, "Book");
  await page.getByText("From the old days (1)").click();
  await expect(page.getByText("★ First Fiber")).toBeVisible();
});

test("reset asks first and then starts over", async ({ page }) => {
  await openFarm(page, opened());
  const gate = page.getByRole("button", { name: "Open the gate" });
  await expect(page.getByRole("heading", { name: "One very round sheep" })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const reset = page.getByRole("button", { name: "Reset game" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await reset.click();
  await expect(gate).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await reset.click();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(gate).toBeVisible();
});

test("a damaged save starts a new game with a warning", async ({ page }) => {
  await openWith(page, writeSave(opened({ buttons: -5 }), 0));
  await expect(page.getByRole("alert")).toContainText("couldn’t be loaded");
  await expect(page.getByRole("button", { name: "Open the gate" })).toBeVisible();
});

test("the game stays playable without WebGL and without storage", async ({ page }) => {
  await withoutFarm(page);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Blocked", "QuotaExceededError");
    };
  });
  await page.goto("/fiber-empire/");
  await expect(farmView(page)).toHaveAttribute("data-farm", "unavailable");
  await expect(farmView(page)).toContainText("needs WebGL");
  // Without the farm there is no yarn ball, so the button stays.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Show gather button").uncheck();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(hand(page)).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Open the gate" }).click();
  await section(page, "Animals");
  await page.getByRole("button", { name: "Shear, Biscuit" }).click();
  await expect(resource(page, "Wool")).toHaveText("4");
  await expect(page.getByRole("alert")).toContainText("can’t be saved", { timeout: 10_000 });
});

test("a section opens at its top", async ({ page }) => {
  await withoutFarm(page);
  await openFarm(page, opened({ step: "evening" }));
  await section(page, "Craft");
  const list = page.locator(".shop-list");
  await list.evaluate((element) => element.scrollTo(0, 400));
  await section(page, "Market");
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
});

/** A late farm: many animals, letters and every kind of fiber. */
function lateFarm(): Farm {
  const start = opened();
  const [biscuit] = start.animals;

  return {
    ...start,
    step: "silk-letters",
    buttons: 123_456,
    treats: 5,
    fibers: { ...start.fibers, wool: 999, alpaca: 999, angora: 999, cashmere: 999, silk: 999 },
    goods: { ...start.goods, scarf: 3, "granny-square": 3 },
    helpers: { ...start.helpers, "yarn-shop": 1 },
    letters: [{ id: 50, template: "twins-kite" }],
    animals: (
      ["sheep", "alpaca", "sheep", "alpaca", "sheep", "alpaca", "sheep", "angora", "goat"] as const
    ).map((kind, id) => ({ ...biscuit!, id, kind, name: `Animal ${id}` })),
    serial: 60,
  };
}

/** How many of these buttons can be pressed without scrolling. */
const reachable = (page: Page, name: RegExp) =>
  page.getByRole("button", { name }).evaluateAll(
    (buttons) =>
      buttons.filter((button) => {
        const list = button.closest(".shop-list")!.getBoundingClientRect();
        const { top, bottom } = button.getBoundingClientRect();

        return top >= list.top && bottom <= list.bottom;
      }).length,
  );

// Below the bars of a phone's browser.
for (const [width, height, animals, crafts] of [
  [360, 560, 2, 2],
  [390, 664, 3, 2],
  [430, 800, 5, 4],
  [667, 331, 2, 1],
  [844, 390, 3, 2],
] as const)
  test(`common actions need little scrolling on a phone at ${width}×${height}`, async ({
    page,
  }) => {
    await withoutFarm(page);
    await page.setViewportSize({ width, height });
    await openFarm(page, lateFarm());

    for (const name of ["Buttons", "Wool", "Alpaca", "Angora", "Cashmere", "Silk"])
      await expect(resource(page, name)).toBeInViewport({ ratio: 1 });

    await section(page, "Animals");
    await expect.poll(() => reachable(page, /^Shear, /)).toBeGreaterThanOrEqual(animals);
    await section(page, "Craft");
    await expect.poll(() => reachable(page, /^Craft /)).toBeGreaterThanOrEqual(crafts);

    const small = await page
      .locator(".shop button, .gather")
      .evaluateAll((buttons) =>
        buttons
          .filter((button) => button.getBoundingClientRect().height < 44)
          .map((button) => button.textContent),
      );

    expect(small).toEqual([]);
  });

test("on an upright phone the panel folds away for the whole farm", async ({ page }) => {
  await withoutFarm(page);
  await page.setViewportSize({ width: 390, height: 664 });
  await openFarm(page, opened());
  const panel = page.locator(".shop-list");
  const whole = page.getByRole("button", { name: "Whole farm" });
  const height = async () => (await farmView(page).boundingBox())!.height;
  const beside = await height();

  await whole.click();
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  await expect(panel).toBeHidden();
  await expect.poll(height).toBeGreaterThan(beside * 1.8);
  // Turning the phone makes room for both.
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(panel).toBeVisible();
  await expect(whole).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(panel).toBeHidden();

  // Any tab brings the panel back, and so does the button.
  await section(page, "Animals");
  await expect(page.getByRole("button", { name: "Shear, Biscuit" })).toBeVisible();
  await whole.click();
  await expect(panel).toBeHidden();
  await whole.click();
  await expect(page.getByRole("button", { name: "Shear, Biscuit" })).toBeVisible();
});

test("larger screens show the farm and the panel without a button to fold it", async ({ page }) => {
  await withoutFarm(page);
  await page.setViewportSize({ width: 669, height: 840 });
  await openFarm(page, opened());
  await expect(page.locator(".shop-list")).toBeVisible();
  await expect(page.getByRole("button", { name: "Whole farm" })).toHaveCount(0);
});

for (const [width, height] of [
  [320, 568],
  [375, 812],
  [740, 360],
  // iPhone Duo: folded, open upright and open sideways below browser bars.
  [466, 560],
  [669, 840],
  [951, 580],
  [1280, 800],
] as const)
  test(`the page never scrolls and all sections stay in one row at ${width}×${height}`, async ({
    page,
  }) => {
    await openFarm(
      page,
      opened({
        step: "home",
        buttons: 123_456,
        fibers: {
          wool: 999,
          alpaca: 999,
          angora: 999,
          cashmere: 999,
          silk: 999,
          red: 9,
          yellow: 9,
          blue: 9,
        },
      }),
    );

    await drawn(page);
    // Resizes a running farm, as unfolding a phone does.
    await page.setViewportSize({ width, height });
    await expect(hand(page)).toBeInViewport({ ratio: 1 });

    // The yarn ball is always in the middle of the farm, and the button on top of it.
    await expect
      .poll(async () => {
        const view = (await farmView(page).boundingBox())!;
        const button = (await hand(page).boundingBox())!;

        return Math.max(
          Math.abs(view.x + view.width / 2 - button.x - button.width / 2),
          Math.abs(view.y + view.height / 2 - button.y - button.height / 2),
        );
      })
      .toBeLessThan(1);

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

    expect(layout).toEqual({ right: 0, bottom: 0, rows: 1, clipped: 0 });
  });

test("the farm stays visible while its size changes", async ({ page }) => {
  await openFarm(page, opened());
  await drawn(page);

  // This observer runs after the farm's own one, right before the browser shows the frame.
  const seen = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const farm = document.querySelector(".farm")!;
        const width = farm.clientWidth;
        const height = farm.clientHeight;
        new ResizeObserver(() => {
          if (farm.clientWidth === width && farm.clientHeight === height) return;
          const copy = document.createElement("canvas").getContext("2d")!;
          copy.drawImage(farm.querySelector("canvas")!, 0, 0, 1, 1);
          resolve(copy.getImageData(0, 0, 1, 1).data[3]!);
        }).observe(farm);
        document.querySelector<HTMLElement>("#app")!.style.height = "400px";
      }),
  );

  expect(await seen).toBe(255);
});

/** A slow computer without a graphics card needs a while to draw a new style. */
const wears = (page: Page, style: string) =>
  expect(farmView(page)).toHaveAttribute("data-animals", style, { timeout: 15_000 });

async function chooseStyle(page: Page, name: string) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Animal style").selectOption(name);
  await page.getByRole("button", { name: "Close settings" }).click();
}

for (const [name, id] of [
  ["Paper", "paper"],
  ["Knitted", "knitted"],
  ["Storybook", "storybook"],
] as const)
  test(`the ${name} style replaces the animals and stays after a reload`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openFarm(page, opened());
    await wears(page, "natural");
    await chooseStyle(page, name);
    await wears(page, id);
    await page.reload();
    await wears(page, id);
    expect(errors).toEqual([]);
  });

test("the last chosen style wins and a reset keeps it", async ({ page }) => {
  await page.goto("/fiber-empire/");
  await wears(page, "natural");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const style = page.getByLabel("Animal style");
  await style.selectOption("Paper");
  await style.selectOption("Storybook");
  await wears(page, "storybook");
  page.on("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Reset game" }).click();
  await expect(style).toHaveValue("storybook");
  await wears(page, "storybook");
});

test("a style that cannot be loaded leaves the animals as they are", async ({ page }) => {
  await page.goto("/fiber-empire/");
  await wears(page, "natural");
  await page.route(/\/assets\/style-/, (route) => route.abort());
  await chooseStyle(page, "Knitted");
  await expect(farmView(page).getByRole("alert")).toContainText(
    "Knitted animals couldn’t be loaded",
  );
  await wears(page, "natural");
  await chooseStyle(page, "Natural");
  await expect(farmView(page).getByRole("alert")).toHaveCount(0);
});

test("the fifth animal points to the styles in the settings", async ({ page }) => {
  const [biscuit] = opened().animals;
  await openFarm(
    page,
    opened({
      step: "evening",
      buttons: 500,
      serial: 20,
      animals: [10, 11, 12, 13].map((id) => ({ ...biscuit!, id, name: `Sheep ${id}` })),
    }),
  );
  await section(page, "Market");
  const hint = page.getByRole("status").getByText("change the animal style in Settings");
  const alpaca = page.getByRole("button", { name: /^Buy .*alpaca$/ });
  await expect(alpaca).toBeVisible();
  await expect(hint).toHaveCount(0);
  await alpaca.click();
  await expect(hint).toBeVisible();
  await chooseStyle(page, "Paper");
  await expect(hint).toHaveCount(0);
});

test("the hundredth press points to the setting that hides the gather button", async ({ page }) => {
  await openFarm(page, { ...almostWool, clicks: 99 });
  const hint = page.getByRole("status").getByText("hide the button in Settings");
  await hand(page).click();
  await expect(resource(page, "Wool")).toHaveText("1");
  await expect(hint).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Show gather button").uncheck();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(hint).toHaveCount(0);
  await expect(hand(page)).toHaveCSS("opacity", "0");
});

test("the yarn ball gathers without the button, which the keyboard still finds", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("droch:fiber-empire:gather-button", "hidden"),
  );
  await openFarm(page, almostWool);
  await drawn(page);
  await expect(hand(page)).toHaveCSS("opacity", "0");
  const box = (await farmView(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(resource(page, "Wool")).toHaveText("1");

  // The keyboard still finds the button.
  await page.getByRole("navigation", { name: "Farm book" }).getByRole("button").first().focus();
  await page.keyboard.press("Shift+Tab");
  await expect(hand(page)).toBeFocused();
  await expect(hand(page)).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(farmView(page)).toContainText("1/10");
});

const language = (page: Page) => page.locator("html");

/** Late in the story, when every section has all its controls. */
const settled = () =>
  opened({
    step: "home",
    buttons: 123_456,
    goods: { ...newFarm().goods, "granny-square": 12, socks: 3 },
    helped: { ...newFarm().helped, brandt: 4 },
    made: { ...newFarm().made, mittens: 20 },
    helpers: { "spinning-wheel": 1, barn: 1, "yarn-shop": 1, "watering-can": 1 },
    bench: [
      { recipe: "mittens", left: 200 },
      { recipe: "granny-square", left: 20 },
    ],
  });

test.describe("in a German browser", () => {
  // Austria stands for all variants of German.
  test.use({ locale: "de-AT" });

  test("the game is German until the player chooses English, which stays", async ({ page }) => {
    await withoutFarm(page);
    await openFarm(page, settled());
    await expect(language(page)).toHaveAttribute("lang", "de");
    await expect(page.getByRole("heading", { name: "Der Hof gehört dir" })).toBeVisible();
    await expect(resource(page, "Knöpfe")).toHaveText("123.456");
    await page.getByRole("button", { name: "Tiere" }).click();
    await expect(page.getByRole("button", { name: "Scheren, Biscuit" })).toBeVisible();

    await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Einstellungen" })).toBeVisible();
    await expect(page.getByLabel("Dein Design")).toBeVisible();
    await page.getByLabel("Sprache").selectOption("English");
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await expect(page.getByLabel("Your theme")).toBeVisible();
    await page.getByRole("button", { name: "Close settings" }).click();
    await expect(page.getByRole("button", { name: "Shear, Biscuit" })).toBeVisible();
    await expect(language(page)).toHaveAttribute("lang", "en");
    await expect(resource(page, "Buttons")).toHaveText("123,456");

    await page.reload();
    await expect(page.getByRole("heading", { name: "The farm is yours" })).toBeVisible();
    await expect(language(page)).toHaveAttribute("lang", "en");
  });

  test("notices, warnings and the reset confirmation are German", async ({ page }) => {
    await withoutFarm(page);
    await openWith(page, writeSave(opened({ buttons: -5 }), 0));
    await expect(page.getByRole("alert")).toContainText("konnte nicht geladen werden");
    await expect(farmView(page)).toContainText("braucht WebGL");
    await page.getByRole("button", { name: "Tor öffnen" }).click();
    await expect(page.getByRole("status")).toContainText("Biscuit ist eingezogen.");
    await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
    const asked = page.waitForEvent("dialog");
    const pressed = page.getByRole("button", { name: "Spiel zurücksetzen" }).click();
    const dialog = await asked;
    expect(dialog.message()).toContain("Die Geschichte beginnt von vorn");
    await dialog.dismiss();
    await pressed;
  });

  test("nothing is cut off on a narrow phone", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await withoutFarm(page);
    await openFarm(page, lateFarm());
    await expect(page.getByRole("button", { name: "Ganzer Hof" })).toBeVisible();

    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });

      for (const name of ["Story", "Tiere", "Garten", "Werkeln", "Markt", "Buch"]) {
        await page.locator(".sections").getByRole("button", { name }).click();
        await expect(page.getByRole("region", { name, exact: true })).toBeVisible();

        // A button grows a little below the pointer, at the edge even past the screen.
        await page.mouse.move(0, 0);

        const cut = await page.evaluate(() =>
          [...document.querySelectorAll(":is(.resources, .shop) *:not(.sr-only)")]
            .filter(
              (element) =>
                element.getClientRects().length &&
                (element.scrollWidth > element.clientWidth + 1 ||
                  element.getBoundingClientRect().right > innerWidth + 0.5) &&
                getComputedStyle(element).display !== "inline",
            )
            .map((element) => `${element.tagName}.${element.className}: ${element.textContent}`),
        );

        expect(cut, `${name} at ${width}`).toEqual([]);
      }
    }
  });
});

test.describe("in a browser of another language", () => {
  test.use({ locale: "fr-FR" });

  test("the game is English until the player chooses German, which stays", async ({ page }) => {
    await withoutFarm(page);
    await page.goto("/fiber-empire/");
    await expect(page.getByRole("button", { name: "Open the gate" })).toBeVisible();
    await expect(language(page)).toHaveAttribute("lang", "en");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Language").selectOption("Deutsch");
    await page.reload();
    await expect(page.getByRole("button", { name: "Tor öffnen" })).toBeVisible();
    await expect(language(page)).toHaveAttribute("lang", "de");
  });
});
