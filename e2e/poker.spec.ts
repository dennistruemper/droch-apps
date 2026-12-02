import { test, expect } from "./fixtures.ts";

declare global {
  interface Window {
    pokerAlertsTest: {
      setHidden: (hidden: boolean) => void;
      setFocused: (focused: boolean) => void;
      rejectNextNotification: boolean;
      notifications: string[];
      sounds: number;
    };
  }
}

test("two anonymous players vote privately, reveal, reset, and reconnect", async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Missing test origin");
  const hostContext = await browser.newContext({ baseURL });
  const guestContext = await browser.newContext({ baseURL });

  const host = await hostContext.newPage(),
    guest = await guestContext.newPage();

  const errors: string[] = [];
  host.on("pageerror", (e) => errors.push(e.message));
  guest.on("pageerror", (e) => errors.push(e.message));

  try {
    await host.goto("/poker/");
    await host.getByLabel("Room name").fill("Browser planning");
    await host.getByLabel("Your name").fill("Alice");
    await host.getByRole("button", { name: "Create room" }).click();
    await expect(host).toHaveURL(/\/poker\/room\/[a-f0-9]{24}$/);
    await expect(host.getByText("Live updates connected")).toBeVisible();
    await guest.goto(host.url());
    await guest.getByLabel("Your name").fill("Bob");
    await guest.getByRole("button", { name: "Join room" }).click();
    await expect(guest.getByText("Live updates connected")).toBeVisible();
    await expect(host.getByRole("row", { name: /Bob/ })).toContainText("Thinking");
    await expect(guest.getByRole("button", { name: "Reveal votes" })).toBeVisible();
    await host.getByRole("button", { name: "Vote 0.5", exact: true }).click();
    await guest.getByRole("button", { name: "Vote for a break", exact: true }).click();
    await expect(host.getByRole("row", { name: /Bob/ })).toContainText("Ready");
    await expect(guest.getByRole("row", { name: /Alice/ })).toContainText("Ready");
    const path = new URL(host.url()).pathname.replace("/poker/room/", "/api/poker/rooms/");
    const privateSnapshot = await (await guestContext.request.get(path)).json();
    expect(
      privateSnapshot.participants.every((p: { vote: string | null }) => p.vote === null),
    ).toBe(true);
    expect(privateSnapshot.you.vote).toBe("☕");
    await guest.reload();
    await expect(
      guest.getByRole("button", { name: "Vote for a break", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(guest.getByRole("row", { name: /Alice/ })).toContainText("Ready");
    const roomUrl = host.url();
    await host.goto("/vortoj/"); // Creator disconnects; the team can continue.
    await guest.getByRole("button", { name: "Reveal votes" }).click();
    await expect(guest.getByText("Votes revealed", { exact: true })).toBeVisible();
    await expect(guest.getByRole("row", { name: /Alice/ }).getByRole("cell")).toHaveText("0.5");
    await expect(guest.getByRole("row", { name: /Bob/ }).getByRole("cell")).toHaveText("☕");
    await guest.getByRole("button", { name: "Start next round" }).click();
    await host.goto(roomUrl);
    await expect(guest.getByRole("heading", { name: "Round 2" })).toBeVisible();
    await expect(guest.getByRole("row", { name: /Bob/ })).toContainText("Thinking");
    await guestContext.setOffline(true);
    await host.getByRole("button", { name: "Vote 8", exact: true }).click();
    await guestContext.setOffline(false);
    await expect(guest.getByRole("row", { name: /Alice/ })).toContainText("Ready", {
      timeout: 20000,
    });
    await guest.getByRole("button", { name: "Vote ?", exact: true }).click();
    await expect(host.getByRole("row", { name: /Bob/ })).toContainText("Ready");
    await guest.getByRole("button", { name: "Clear my vote" }).click();
    await expect(host.getByRole("row", { name: /Bob/ })).toContainText("Thinking");
    expect(errors).toEqual([]);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test("room creation errors explain recovery and allow a retry", async ({ page }) => {
  await page.goto("/poker/");
  await page.getByLabel("Room name").fill("Retry planning");
  await page.getByLabel("Your name").fill("Alice");
  await page.route("**/api/poker/rooms", (route) => route.abort("failed"));
  await page.getByRole("button", { name: "Create room" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Cannot reach the poker server. Check your connection and try again.",
  );
  await expect(page.getByRole("button", { name: "Create room" })).toBeEnabled();
  await page.unroute("**/api/poker/rooms");
  await page.getByRole("button", { name: "Create room" }).click();
  await expect(page.getByText("Live updates connected")).toBeVisible();
});

test("background rounds show alerts once and respect the room's saved choices", async ({
  page: host,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Missing test origin");
  const guestContext = await browser.newContext({ baseURL });

  try {
    const guest = await guestContext.newPage();
    await guest.addInitScript(() => {
      // Headless Chromium can keep both pages visible. Drive the same visibility event as a tab switch.
      let hidden = false;
      let focused = true;
      Object.defineProperty(document, "hidden", { get: () => hidden });
      Object.defineProperty(document, "hasFocus", { value: () => focused });
      window.pokerAlertsTest = {
        setHidden(value) {
          hidden = value;
          document.dispatchEvent(new Event("visibilitychange"));
        },
        setFocused(value) {
          focused = value;
          window.dispatchEvent(new Event(value ? "focus" : "blur"));
        },
        rejectNextNotification: false,
        notifications: [],
        sounds: 0,
      };

      class TestNotification extends EventTarget {
        static permission = "default";
        static async requestPermission() {
          return (this.permission = "granted");
        }
        constructor(title: string) {
          super();

          if (window.pokerAlertsTest.rejectNextNotification) {
            window.pokerAlertsTest.rejectNextNotification = false;
            queueMicrotask(() => this.dispatchEvent(new Event("error")));

            return;
          }

          window.pokerAlertsTest.notifications.push(title);
        }
        close() {}
      }

      Object.defineProperty(window, "Notification", { value: TestNotification });

      class TestAudioContext extends AudioContext {
        override createBufferSource() {
          const source = super.createBufferSource();
          const start = source.start.bind(source);
          source.start = (...args) => {
            start(...args);
            window.pokerAlertsTest.sounds++;
          };

          return source;
        }
      }

      Object.defineProperty(window, "AudioContext", { value: TestAudioContext });
    });

    await host.goto("/poker/");
    await host.getByLabel("Your name").fill("Alice");
    await host.getByRole("button", { name: "Create room" }).click();
    await expect(host.getByText("Live updates connected")).toBeVisible();
    await guest.goto(host.url());
    await guest.getByLabel("Your name").fill("Bob");
    await guest.getByRole("button", { name: "Join room" }).click();
    await expect(guest.getByText("Live updates connected")).toBeVisible();

    const settings = guest.getByRole("button", { name: "Settings", exact: true });
    const desktop = guest.getByLabel("Desktop notifications", { exact: true });
    const sound = guest.getByLabel("Card shuffle sound");
    const preview = guest.getByRole("button", { name: "Preview sound" });
    const allow = guest.getByRole("button", { name: "Allow desktop notifications" });
    const testNotification = guest.getByRole("button", { name: "Test desktop notification" });
    const nextRound = host.getByRole("button", { name: "Start next round" });

    const visibility = (hidden: boolean) =>
      guest.evaluate((value) => window.pokerAlertsTest.setHidden(value), hidden);

    const alerts = () =>
      guest.evaluate(() => ({
        notifications: window.pokerAlertsTest.notifications,
        sounds: window.pokerAlertsTest.sounds,
      }));

    await settings.click();
    await expect(desktop).toBeChecked();
    await expect(sound).toBeChecked();
    await allow.click();
    await expect(allow).toBeHidden();
    await guest.evaluate(() => {
      window.pokerAlertsTest.rejectNextNotification = true;
    });
    await testNotification.click();
    await expect(guest.getByRole("status")).toContainText("couldn’t show a notification");
    await testNotification.click();
    await expect(guest.getByRole("status")).toContainText("If no banner appears");
    await preview.click();
    const testSent = "Scrum poker test notification";
    await expect.poll(alerts).toEqual({ notifications: [testSent], sounds: 1 });
    await guest.keyboard.press("Escape");

    await visibility(true);
    await nextRound.click();
    await expect(guest).toHaveTitle(/^Round 2 started/);
    await expect.poll(alerts).toEqual({ notifications: [testSent, "Round 2 started"], sounds: 2 });
    await host.getByRole("button", { name: "Vote 8", exact: true }).click();
    await expect(guest.getByRole("row", { name: /Alice/ })).toContainText("Ready");
    expect(await alerts()).toEqual({ notifications: [testSent, "Round 2 started"], sounds: 2 });
    await visibility(false);
    await expect(guest).toHaveTitle("Scrum poker · Droch apps");

    await settings.click();
    await guest.route("**/api/poker/rooms/*/round-alerts", (route) => route.abort("failed"));
    await sound.click();
    await expect(guest.getByRole("alert")).toHaveText(
      "Could not save your round alert setting. Try changing it again.",
    );
    await expect(sound).toBeChecked();

    await guest.unroute("**/api/poker/rooms/*/round-alerts");
    await sound.click();
    await expect(guest.getByRole("alert")).toBeHidden();
    await expect(sound).toBeEnabled();
    await expect(sound).not.toBeChecked();
    await guest.keyboard.press("Escape");
    await guest.evaluate(() => window.pokerAlertsTest.setFocused(false));
    await nextRound.click();
    await expect(guest).toHaveTitle(/^Round 3 started/);
    await expect.poll(alerts).toEqual({
      notifications: [testSent, "Round 2 started", "Round 3 started"],
      sounds: 2,
    });
    await guest.evaluate(() => window.pokerAlertsTest.setFocused(true));
    await expect(guest).toHaveTitle("Scrum poker · Droch apps");
    await guest.reload();
    await expect(guest.getByText("Live updates connected")).toBeVisible();
    expect(await alerts()).toEqual({ notifications: [], sounds: 0 });
    await settings.click();
    await expect(sound).not.toBeChecked();
    await expect(desktop).toBeChecked();

    await guest.route("**/api/poker/rooms/*/events", (route) =>
      route.fulfill({ contentType: "text/event-stream", body: "event: expired\ndata: {}\n\n" }),
    );
    await guest.reload();
    await expect(guest.getByRole("alert")).toHaveText("This room has expired.");
    await settings.click();
    await expect(guest.getByRole("group", { name: "New round alerts" })).toHaveCount(0);
  } finally {
    await guestContext.close();
  }
});

test("settings contain the theme and the room title clears only its initial default", async ({
  page,
}) => {
  await page.goto("/poker/");
  const title = page.getByLabel("Room name");
  await expect(title).toHaveValue("Sprint planning");
  await title.click();
  await expect(title).toHaveValue("");
  await title.fill("My sprint");
  await page.getByLabel("Your name").click();
  await title.click();
  await expect(title).toHaveValue("My sprint");
  await expect(page.getByLabel("Your theme")).toBeHidden();
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.getByLabel("Your theme").selectOption("ink");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(settings).toBeFocused();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ink");
  await expect(title).toHaveValue("Sprint planning");
  await page.getByLabel("Your name").fill("Default host");
  await page.getByRole("button", { name: "Create room" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sprint planning");
  await settings.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});
