import { test, expect } from "./fixtures.ts";

// Every test also fails on Content-Security-Policy violations through the shared
// fixture; these check the policy itself on each app's entry page.
const pages = [
  "/",
  "/poker/",
  "/vortoj/",
  "/kunludo/",
  "/vigla/",
  "/schlezaz/",
  "/avantago/",
  "/fiber-empire/",
  "/enigmo/?code=YMIR",
];

test.beforeEach(async ({ request }) => {
  // The Vite development server injects inline code and sends no policy.
  const development = (await (await request.get("/poker/")).text()).includes("/@vite/client");

  test.skip(development, "Development server has no policy");
});

for (const path of pages) {
  test(`${path} loads under a strict policy`, async ({ page }) => {
    const response = await page.goto(path);
    const policy = response?.headers()["content-security-policy"] ?? "";

    expect(policy).toMatch(/^default-src 'self'; script-src 'self'[^;]*; object-src 'none'/);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toMatch(/unsafe/);
    expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  });
}

test("Vigla's pre-paint theme script runs under its hash", async ({ page }) => {
  await page.goto("/vigla/");
  await page.evaluate(() => localStorage.setItem("droch:vigla:theme", "ocean"));
  await page.reload();
  // A refused inline script would also fail this test through the violation fixture.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ocean");
});

test("injected inline script and framing are refused", async ({ page, cspViolations }) => {
  await page.goto("/vortoj/");

  const injected = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injectedByTest = true";
    document.head.append(script);

    return "injectedByTest" in window;
  });

  expect(injected).toBe(false);
  await expect
    .poll(() => cspViolations.map(({ directive }) => directive))
    .toContain("script-src-elem");

  // Even this same-origin page may not show the site in a frame (frame-ancestors).
  const framed = await page.evaluate(
    () =>
      new Promise<boolean>((settled) => {
        const frame = document.createElement("iframe");
        frame.addEventListener("load", () =>
          settled(Boolean(frame.contentDocument?.querySelector("#app"))),
        );
        frame.src = "/poker/";
        document.body.append(frame);
      }),
  );

  expect(framed).toBe(false);
});
