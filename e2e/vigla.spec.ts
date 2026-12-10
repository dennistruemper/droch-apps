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
      await page.getByLabel(/^Target(:| \()/).fill(target);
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
    // One test day per test week: no second or early test day is offered.
    await expect(page.getByRole("button", { name: "Start test day" })).toHaveCount(0);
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

test("Vigla logs training, corrects and retires, and recovers from an expired session", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(!localAuth(baseURL ?? ""), "Vigla checks require the isolated local test auth mode");
  test.setTimeout(90_000);

  const email = `vigla-${randomUUID()}@example.test`;
  await signIn(page, email, "Tom");
  await page.getByRole("button", { name: "Set goals" }).click();

  for (const [track, target] of [
    ["Deep squat form", "10"],
    ["Max hang", "60"],
  ] as const) {
    await page.getByRole("button", { name: new RegExp(`${track} no active goal`) }).click();
    await page.getByLabel(/^Target(:| \()/).fill(target);
    await page.getByRole("button", { name: "Set goal", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(`${track} target`) })).toBeVisible();
  }

  // An exercise pays fully onto one goal and half onto another.
  await page.getByRole("button", { name: "+ Add exercise" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Scapular pulls");
  await sheet.getByRole("combobox", { name: "Max hang" }).selectOption("primary");
  await sheet.getByRole("combobox", { name: "Deep squat form" }).selectOption("secondary");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: /Scapular pulls/ }).click();
  await sheet.getByLabel("Name").fill("Scap pulls");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: /Scap pulls Hang · primary/ })).toBeVisible();

  await page.getByRole("link", { name: "Training" }).click();
  await page.getByRole("button", { name: "+ Log session" }).click();
  await page.getByLabel("Minutes").fill("25");
  await page.getByRole("combobox", { name: "Exercise" }).selectOption({ label: "Scap pulls" });
  // The unit defaults to the kind of the exercise's primary goal: seconds for Max hang.
  await page.getByLabel("Seconds", { exact: true }).fill("30");
  await page.getByLabel("Extra load, kg").fill("5");
  await page.getByRole("combobox", { name: "RPE (optional)" }).selectOption("7");
  await page.getByLabel("Note").fill("slow");
  await page.getByRole("button", { name: "+ Add set" }).click();
  await page.getByRole("button", { name: "+ Add set" }).click();
  await page.getByRole("button", { name: "Remove" }).last().click();
  await page
    .getByRole("group", { name: "Set 2 unit" })
    .getByRole("button", { name: "Reps" })
    .click();
  // Input beyond the event schema's bounds is explained and never saved.
  await page.getByLabel("Reps", { exact: true }).fill("15000");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByRole("alert")).toContainText("Set 2: enter reps from 0 to 10000");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByText("Session with 2 sets saved")).toBeVisible();

  const session = page.locator(".sess");
  await expect(session).toContainText("25 min");
  await expect(session).toContainText("Scap pulls");
  await expect(session).toContainText("RPE 7");
  await page.getByRole("button", { name: /, training$/ }).click();
  await expect(page.getByRole("heading", { name: "Selected day" })).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Distribution" }).click();
  // Primary sets count fully, secondary ones half.
  await expect(page.locator(".bar").filter({ hasText: "Max hang" })).toContainText("2");
  await expect(page.locator(".bar").filter({ hasText: "Deep squat form" })).toContainText("1");

  await page.getByRole("link", { name: "Today" }).click();
  // A double tap starts one test day; a second one would stay open after completing.
  await page.getByRole("button", { name: "Start test day" }).dblclick();
  await expect(page.getByRole("heading", { name: "Deep squat form" })).toBeVisible();

  for (const group of await page.locator(".o3").all())
    await group.getByRole("button").first().click();
  await page.getByRole("button", { name: "Save & next" }).click();
  await page.getByLabel("Result in seconds").fill("30");
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "Complete test day" }).click();
  await expect(
    page.getByRole("heading", { name: /^Next test week: .* \(in 4 weeks\)$/ }),
  ).toBeVisible();

  // A new cadence applies from this week on and counts from the counted test week.
  await page.getByRole("link", { name: "Manage" }).click();
  await page.getByRole("combobox", { name: "Test week every" }).selectOption("6");
  await page.getByRole("button", { name: "Save cadence" }).click();
  await expect(page.getByText("Test cadence saved")).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("heading", { name: /\(in 6 weeks\)$/ })).toBeVisible();

  // Correct one rubric score; the total follows.
  await page.goto("/vigla/goal/preset:deep-squat-form");
  await expect(page.locator(".big")).toContainText("0");
  await page.getByRole("button", { name: /^Correct .* result$/ }).click();
  await sheet
    .getByRole("group", { name: "Heels stay down" })
    .getByRole("button", { name: "2" })
    .click();
  await sheet.getByRole("button", { name: "Save correction" }).click();
  await expect(page.locator(".big")).toContainText("2");
  await expect(page.getByText("edited")).toBeVisible();

  // Retire the goal as reached; it moves to the earlier goals.
  await page.getByRole("button", { name: "Edit target" }).click();
  await sheet.getByRole("button", { name: "Retire goal…" }).click();
  await sheet.getByRole("button", { name: "Reached" }).click();
  await expect(page.getByRole("heading", { name: "Earlier goals" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set goal" })).toBeVisible();

  // Void a mistyped result; the goal has no result left.
  await page.goto("/vigla/goal/preset:max-hang");
  await expect(page.getByText("Scap pulls")).toBeVisible();
  await page.getByRole("button", { name: /^Correct .* result$/ }).click();
  await sheet.getByLabel("Reason for voiding (optional)").fill("wrong grip");
  await sheet.getByRole("button", { name: "Void result" }).click();
  await expect(page.getByText("No results yet")).toBeVisible();

  // A mistyped goal is voided rather than retired.
  await page.getByRole("button", { name: "Edit target" }).click();
  await sheet.getByRole("button", { name: "Void (mistyped)" }).click();
  await sheet.getByRole("button", { name: "Void goal" }).click();
  await expect(page.getByRole("button", { name: "Set goal" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

  // A rejected session keeps local changes and syncs them after signing in again.
  await context.clearCookies();
  await page.getByRole("link", { name: "Manage" }).click();
  await page.getByRole("button", { name: /Max pull-ups no active goal/ }).click();
  await page.getByLabel(/^Target(:| \()/).fill("15");
  await page.getByRole("button", { name: "Set goal", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Your session has ended");
  await signIn(page, email);
  await page.getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("button", { name: /Max pull-ups target 15/ })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

  // Another account signing in on this browser replaces the shared cookie. Vigla
  // pauses syncing instead of mixing the logs and asks for this log's user.
  await page.evaluate(async (other) => {
    const post = (path: string, body: unknown) =>
      fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    await post("/api/auth/code", { email: other });
    const verified = await post("/api/auth/verify", { email: other, code: "9999", name: "Ola" });

    if (!verified.ok) throw new Error(`Second sign-in failed: ${verified.status}`);
  }, `vigla-other-${randomUUID()}@example.test`);
  await page.getByRole("button", { name: /Max push-ups no active goal/ }).click();
  await page.getByLabel(/^Target(:| \()/).fill("30");
  await page.getByRole("button", { name: "Set goal", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("signed in to another account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("button", { name: /Max push-ups target 30/ })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
});
