import { test, expect } from "./fixtures.ts";
import type { Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

/** Only the isolated local stacks accept the fixed code 9999. */
function localAuth(origin: string) {
  if (process.env.TEST_AUTH_MODE === "local") return true;

  return ["test", "dev"].some((mode) => {
    const file = resolve(`.local/${mode}/.env`);

    if (!existsSync(file)) return false;
    const environment = readFileSync(file, "utf8");

    return (
      environment.includes(`APP_ORIGIN=${origin}\n`) && environment.includes("AUTH_MODE=local\n")
    );
  });
}

async function signIn(page: Page, email: string, name?: string) {
  await page.goto("/vigla/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  if (name) {
    await page.getByLabel("Account display name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Save name", exact: true }).click();
  }

  await expect(page.getByRole("link", { name: "Today" })).toBeVisible();
}

const syncStatus = (page: Page) => page.getByRole("button", { name: /^Sync status:/ });

async function expectNoHorizontalScroll(page: Page) {
  // Name the overflowing elements so a failure points at the layout to fix.
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map((element) => `${element.tagName.toLowerCase()} ${element.getAttribute("class") ?? ""}`)
      .slice(0, 5),
  );

  expect(wide, `${page.url()} overflows horizontally`).toEqual([]);
}

test("Vigla records a test day, works offline and syncs a correction to another device", async ({
  browser,
  baseURL,
}) => {
  test.skip(!localAuth(baseURL ?? ""), "Vigla checks require the isolated local test auth mode");
  test.setTimeout(90_000);

  const email = `vigla-${randomUUID()}@example.test`;
  const laptop = await browser.newContext({ viewport: { width: 375, height: 812 } });

  try {
    const page = await laptop.newPage();
    await signIn(page, email, "Vera");

    // The presets are seeded once the first sync confirms an empty log.
    await page.getByRole("button", { name: "Set goals" }).click();
    await expect(page.getByRole("button", { name: /Horse stance hold/ })).toBeVisible();

    for (const [track, target] of [
      ["Deep squat form", "10"],
      ["Max hang", "60"],
      ["Max pull-ups", "12"],
    ] as const) {
      await page.getByRole("button", { name: new RegExp(`${track} no active goal`) }).click();
      await page.getByLabel(/^Target \(/).fill(target);
      await page.getByRole("button", { name: "Set goal", exact: true }).click();
      await expect(
        page.getByRole("button", { name: new RegExp(`${track} target ${target}`) }),
      ).toBeVisible();
    }

    await expectNoHorizontalScroll(page);

    await page.getByRole("link", { name: "Today" }).click();
    await page.getByRole("button", { name: "Start test day" }).click();

    await expect(page.getByRole("heading", { name: "Deep squat form" })).toBeVisible();

    for (const group of await page.locator(".o3").all())
      await group.getByRole("button").last().click();
    await page.getByRole("button", { name: "Save & next" }).click();

    await expect(page.getByRole("heading", { name: "Max hang" })).toBeVisible();
    await page.getByLabel("Result in seconds").fill("42");
    await page.getByRole("button", { name: "Save & next" }).click();

    await expect(page.getByRole("heading", { name: "Max pull-ups" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    for (let rep = 0; rep < 8; rep++) await page.getByRole("button", { name: "+1 rep" }).click();
    await expect(page.getByLabel("Reps")).toHaveText("8");
    await page.getByRole("button", { name: "Finish" }).click();

    await expect(page.getByRole("heading", { name: /^Test day, / })).toBeVisible();
    await page.getByRole("button", { name: "Complete test day" }).click();
    await expect(page.getByText("Test day completed")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Next test / })).toBeVisible();
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");

    // Wait for the worker to control this page, then reload without a network.
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await laptop.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Next test / })).toBeVisible();
    await expect(syncStatus(page)).toHaveAccessibleName(/Offline · Synced/);

    await page.goto("/vigla/goal/preset:max-hang");
    await expect(page.locator(".big")).toContainText("42");
    await page.getByRole("button", { name: /^Correct .* result$/ }).click();
    await page.getByLabel("Corrected result (s)").fill("45");
    await page.getByRole("button", { name: "Save correction" }).click();
    await expect(page.locator(".big")).toContainText("45");
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Offline · 1 unsynced");

    await laptop.setOffline(false);
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", {
      timeout: 15_000,
    });

    // A second device signs in separately and starts with an empty local log.
    const phone = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const other = await phone.newPage();
    await signIn(other, email);
    await other.goto("/vigla/goal/preset:max-hang");
    await expect(other.locator(".big")).toContainText("45");
    await expectNoHorizontalScroll(other);

    for (const path of ["/vigla/", "/vigla/training", "/vigla/manage"]) {
      await other.goto(path);
      await expect(other.getByRole("link", { name: "Today" })).toBeVisible();
      await expectNoHorizontalScroll(other);
    }

    await phone.close();

    // The worker's scope is /vigla/; sibling apps stay uncontrolled.
    await page.goto("/vortoj/");
    await expect(page.getByLabel("Email address").or(page.getByText(/Account:/))).toBeVisible();
    expect(await page.evaluate(() => navigator.serviceWorker.controller === null)).toBe(true);
  } finally {
    await laptop.close();
  }
});
