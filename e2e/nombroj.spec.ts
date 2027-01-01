import type { Page } from "@playwright/test";
import { randomInt, randomUUID } from "node:crypto";
import { test, expect, localStackMode } from "./fixtures.ts";

// Headless browsers count as automated clients, so visits use an ordinary browser name.
test.use({
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
});

async function signIn(page: Page, email: string) {
  await page.goto("/nombroj/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** A new administrator each time: parallel tests would use up each other's sign-in codes. */
async function signInAsAdministrator(page: Page) {
  await signIn(page, `nombroj.owner.${randomInt(1_000_000, 1_000_000_000)}@droch.dev`);
  await page.getByLabel("Account display name", { exact: true }).fill("Administrator");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
}

test("an administrator sees counted visits per app", async ({ page, baseURL }) => {
  test.skip(!localStackMode(baseURL ?? ""), "The Nombroj test account requires local test auth");

  await page.goto("/poker/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('a[href="/nombroj/"]')).toHaveCount(0);

  await signInAsAdministrator(page);

  const button = page.getByRole("button", { name: "Scrum poker" });
  const poker = page.getByRole("row").filter({ has: button });

  await expect(page.getByRole("columnheader", { name: "Visitors today" })).toBeVisible();
  await expect(poker.getByRole("cell").nth(1)).not.toHaveText("0");
  // Scrum poker has no sign-in, so there are no accounts to count.
  await expect(poker.getByRole("cell").last()).toHaveText("–");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("img", { name: /^Visitors per day/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "/poker/", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("reading Kunludo and Vortoj signed in counts as using both", async ({ page, baseURL }) => {
  test.skip(!localStackMode(baseURL ?? ""), "The Nombroj test account requires local test auth");

  await signInAsAdministrator(page);
  await expect(page.getByRole("table")).toBeVisible();

  // Opening the apps is enough; nothing is saved in them.
  for (const app of ["kunludo", "vortoj"]) {
    const answered = page.waitForResponse(
      (response) => response.url().includes(`/api/${app}/`) && response.ok(),
    );

    await page.goto(`/${app}/`);
    await answered;
  }

  await page.goto("/nombroj/");
  await page.getByRole("link", { name: "Across apps" }).click();
  await expect(page).toHaveURL(/\/nombroj\/across\/$/);

  const kunludo = page.getByRole("button", { name: /^Kunludo .*also use Vortoj/ });
  const vortoj = page.getByRole("button", { name: /^Vortoj .*also use Kunludo/ });

  // Keyboard focus highlights like hovering.
  await page.keyboard.press("Tab");
  await kunludo.focus();
  await expect(vortoj).toContainText("shared");
  await page.keyboard.press("Enter");
  await expect(kunludo).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");

  // A second tap releases an app, although it keeps the focus.
  await kunludo.getByText("Kunludo").click();
  await page.mouse.move(0, 0);
  await expect(kunludo).toHaveAttribute("aria-pressed", "false");
  await expect(vortoj).not.toContainText("shared");

  await page.goBack();
  await expect(page.getByRole("table")).toBeVisible();
  await page.goto("/nombroj/across/");
  await expect(page.getByRole("heading", { name: "Used together" })).toBeVisible();
});

test("the app list shows Nombroj only while an administrator is signed in", async ({
  page,
  baseURL,
}) => {
  test.skip(!localStackMode(baseURL ?? ""), "The Nombroj test account requires local test auth");

  const entry = page.getByRole("link", { name: "Nombroj" });

  const openList = async () => {
    const answered = page.waitForResponse("**/api/nombroj/access");

    await page.goto("/");
    await (await answered).finished();
    await expect(page.getByRole("link", { name: "Kunludo" })).toBeVisible();
  };

  await openList();
  await expect(entry).toBeHidden();

  await signInAsAdministrator(page);
  await expect(page.getByRole("table")).toBeVisible();
  await openList();
  await entry.click();
  await expect(page.getByRole("table")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("link", { name: "Kunludo" })).toBeVisible();
  await expect(entry).toBeHidden();
});

test("other accounts cannot see the statistics", async ({ page, baseURL }) => {
  test.skip(!localStackMode(baseURL ?? ""), "Signing in requires local test auth");

  await signIn(page, `visitor-${randomUUID()}@example.test`);
  await page.getByLabel("Account display name", { exact: true }).fill("Visitor");
  await page.getByRole("button", { name: "Save name", exact: true }).click();

  await expect(page.getByRole("alert")).toHaveText("This account cannot see the statistics.");
  await expect(page.getByRole("table")).toHaveCount(0);

  const answered = page.waitForResponse("**/api/nombroj/access");

  await page.goto("/");
  expect(await (await answered).json()).toEqual({ allowed: false });
  await expect(page.getByRole("link", { name: "Nombroj" })).toBeHidden();
});

test("an administrator records an objection by email and takes it back", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(!localStackMode(baseURL ?? ""), "The Nombroj test account requires local test auth");

  const register = async (target: Page, email: string) => {
    await signIn(target, email);
    await target.getByLabel("Account display name", { exact: true }).fill("Objection");
    await target.getByRole("button", { name: "Save name", exact: true }).click();
  };

  const email = `objecting-${randomUUID()}@example.test`;
  const other = await browser.newContext();
  const person = await other.newPage();

  await register(person, email);
  await expect(person.getByRole("alert")).toBeVisible();
  await other.close();

  await register(page, `nombroj.owner.${randomInt(1_000_000, 1_000_000_000)}@droch.dev`);
  await page.getByRole("link", { name: "Objections" }).click();

  const address = page.getByLabel("Email address");
  const status = page.getByRole("status");

  await address.fill(`unknown-${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Stop counting" }).click();
  await expect(page.getByRole("alert")).toHaveText("No account has this email address.");

  await address.fill(email.toUpperCase());
  await page.getByRole("button", { name: "Stop counting" }).click();
  await expect(status).toHaveText("The account is no longer counted.");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The address leaves the screen again; nobody who objected is listed.
  await expect(address).toHaveValue("");

  await address.fill(email);
  await page.getByRole("button", { name: "Count again" }).click();
  await expect(status).toHaveText("The account is counted again.");
});
