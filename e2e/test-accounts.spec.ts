import { test, expect } from "./fixtures.ts";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Test accounts exist only on the isolated local stacks (and previews). */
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

test("a fresh scenario copy signs in to Vigla in its prepared state", async ({ page, baseURL }) => {
  test.skip(!localAuth(baseURL ?? ""), "Test accounts require the isolated local test auth mode");

  await page.goto("/");
  await page.getByRole("link", { name: "Test accounts" }).click();
  await expect(page.getByRole("heading", { name: "Test accounts", level: 1 })).toBeVisible();

  // The first start seeded one account per scenario.
  const overdue = page.getByRole("article").filter({ hasText: "Overdue" });

  await expect(overdue.getByText("vigla.overdue@droch.dev", { exact: true })).toBeVisible();

  await overdue.getByRole("button", { name: "Create a fresh copy" }).click();

  const created = (await page.getByRole("status").locator("code").textContent())!;

  expect(created).toMatch(/^vigla\.overdue\.\d+@droch\.dev$/);
  await expect(overdue.getByText(created, { exact: true })).toBeVisible();

  await page.goto("/vigla/");
  await page.getByLabel("Email address").fill(created);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  // The account's name is set, so no name prompt follows.
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(/^Overdue since week of /i)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start test day/ })).toBeVisible();
});
