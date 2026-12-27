import { test, expect, localStackMode } from "./fixtures.ts";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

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

/** Set a target from Manage and see it in the goal's row. */
async function setTarget(page: Page, goal: string, target: string) {
  await page.getByRole("button", { name: `Set target: ${goal}` }).click();
  await page.getByLabel(/^Target(:| \()/).fill(target);
  await page.getByRole("dialog").getByRole("button", { name: "Set target", exact: true }).click();
  await expect(page.getByRole("button", { name: `Edit target: ${goal}` })).toBeVisible();
}

/** Start a test day from Today: the start asks first. */
async function startTestDay(page: Page, tap: "click" | "dblclick" = "click") {
  await page.getByRole("button", { name: "Start test day…" }).click();
  await page.getByRole("button", { name: "Start now" })[tap]();
}

/** Visible on the first screen and not covered by the fixed tab bar. */
async function expectAboveTabs(page: Page, name: string) {
  const box = await page.getByRole("button", { name, exact: true }).boundingBox();
  const tabs = await page.locator(".tabs").boundingBox();

  expect(box, `${name} is rendered`).not.toBeNull();
  expect(box!.y + box!.height, `${name} is above the tab bar`).toBeLessThanOrEqual(
    tabs?.y ?? page.viewportSize()!.height,
  );
}

test("Vigla skips a history read on idle sync and shows a page committed before a failure", async ({
  page,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );

  const firstSync = page.waitForRequest((entry) => entry.url().endsWith("/api/vigla/sync"));
  await signIn(page, `vigla-${randomUUID()}@example.test`, "Vera");
  const actorId: string = (await firstSync).postDataJSON().expectedUserId;
  await page.getByRole("button", { name: "Set targets" }).click();
  await expect(page.getByRole("button", { name: "Set target: Max hang" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");

  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, "getAll");
    const getAll: IDBObjectStore["getAll"] = descriptor?.value;

    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === "events") performance.mark("vigla-test-event-read");

      return getAll.apply(this, args);
    };
  });

  await syncStatus(page).click();
  const sheet = page.getByRole("dialog", { name: "Sync" });
  const syncNow = sheet.getByRole("button", { name: "Sync now" });

  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/vigla/sync") && response.ok()),
    syncNow.click(),
  ]);
  await expect(syncNow).toBeEnabled();

  // An idle sync still reads the upload queue. It skips the second read for the projection.
  expect(
    await page.evaluate(() => performance.getEntriesByName("vigla-test-event-read").length),
  ).toBe(1);

  const now = Date.now();

  const peer = await page.request.post("/api/vigla/sync", {
    headers: { Origin: baseURL! },
    data: {
      expectedUserId: actorId,
      cursor: 0,
      build: "test",
      push: [
        {
          id: `${now}:0000:fixturephone`,
          actorId,
          occurredAt: new Date(now).toISOString(),
          type: "goal.set",
          version: 1,
          payload: { goalId: "peer-hang", trackId: "preset:max-hang", target: 42 },
        },
      ],
    },
  });

  expect(peer.ok()).toBe(true);
  let pageSent = false;

  await page.route("**/api/vigla/sync", async (route) => {
    if (pageSent) {
      await route.fulfill({ status: 503, json: { error: "Sync paused for this test." } });

      return;
    }

    pageSent = true;
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, hasMore: true } });
  });

  await syncNow.click();
  await expect(sheet.getByText("Sync unavailable, retrying")).toBeVisible();
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit target: Max hang" })).toBeVisible();
});

test("Vigla reloads changed history after another tab has already synced it", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );

  // This tab has to discover the change through IndexedDB on its next sync.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "BroadcastChannel");
  });

  await signIn(page, `vigla-${randomUUID()}@example.test`, "Vera");
  await page.getByRole("button", { name: "Set targets" }).click();
  await expect(page.getByRole("button", { name: "Set target: Max hang" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");

  const other = await context.newPage();

  try {
    await other.goto("/vigla/manage");
    await setTarget(other, "Max hang", "42");
    await expect(syncStatus(other)).toHaveAccessibleName("Sync status: Synced");
    await expect(page.getByRole("button", { name: "Set target: Max hang" })).toBeVisible();

    await syncStatus(page).click();
    const sheet = page.getByRole("dialog", { name: "Sync" });
    const syncNow = sheet.getByRole("button", { name: "Sync now" });

    const [response] = await Promise.all([
      page.waitForResponse(
        (response) => response.url().endsWith("/api/vigla/sync") && response.ok(),
      ),
      syncNow.click(),
    ]);

    expect(await response.json()).toMatchObject({ acknowledged: [], events: [], rejected: [] });
    await expect(syncNow).toBeEnabled();
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit target: Max hang" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("Vigla recovers an ID collision and keeps both independent sets", async ({
  page,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );

  const firstSync = page.waitForRequest((entry) => entry.url().endsWith("/api/vigla/sync"));
  await signIn(page, `vigla-${randomUUID()}@example.test`, "Vera");
  const actorId: string = (await firstSync).postDataJSON().expectedUserId;
  await expect(page.getByRole("button", { name: "Set targets" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");

  type Payload = {
    sessionId?: string;
    exerciseId?: string;
    setId?: string;
    reps?: number;
    name?: string;
  };

  const time = Date.now();

  const event = (counter: number, type: string, payload: Payload) => ({
    id: `${time}:${String(counter).padStart(4, "0")}:fixturephone`,
    actorId,
    type,
    payload,
    version: 1,
    occurredAt: new Date(time).toISOString(),
  });

  const sessionId = "conflict-session";
  const exerciseId = "conflict-push-ups";
  const setFields = { sessionId, exerciseId };
  const exercise = event(0, "exercise.defined", { exerciseId, name: "Push-ups" });
  const session = event(1, "training.session-started", { sessionId });
  const accepted = event(2, "training.set-logged", { ...setFields, setId: "accepted", reps: 6 });
  const acceptedCorrection = event(3, "training.set-corrected", { setId: "accepted", reps: 11 });
  const localSet = event(2, "training.set-logged", { ...setFields, setId: "local", reps: 8 });
  const localCorrection = event(3, "training.set-corrected", { setId: "accepted", reps: 99 });
  const peerSet = event(4, "training.set-logged", { ...setFields, setId: "peer", reps: 4 });

  const unsharedSet = event(4, "training.set-logged", {
    ...setFields,
    sessionId: "unshared-session",
    setId: "unshared",
    reps: 3,
  });

  const laterCorrection = event(5, "training.set-corrected", { setId: "local", reps: 9 });

  const pushFromPeer = await page.request.post("/api/vigla/sync", {
    headers: { Origin: baseURL! },
    data: {
      expectedUserId: actorId,
      cursor: 0,
      build: "test",
      push: [exercise, session, accepted, acceptedCorrection, peerSet],
    },
  });

  expect(pushFromPeer.ok()).toBe(true);

  type Snapshot = {
    cursor: number;
    logId: string;
    events: { event: ReturnType<typeof event>; serverSeq: number }[];
  };

  const snapshot: Snapshot = await pushFromPeer.json();

  // An older device has different envelopes under IDs it has pulled past.
  // Its first conflict was already refused. The other changes are still queued.
  await page.goto("/api/vigla/status");
  await page.evaluate(
    async ({ user, previous, refused, offlineEvents }) => {
      const database = `droch-vigla-${user}`;

      await new Promise<void>((resolve, reject) => {
        const remove = indexedDB.deleteDatabase(database);
        remove.onsuccess = () => resolve();
        remove.onerror = () => reject(remove.error);
      });

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(database, 1);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);

        open.onupgradeneeded = () => {
          const events = open.result.createObjectStore("events", { keyPath: "event.id" });
          events.createIndex("serverSeq", "serverSeq", { unique: true });

          open.result.createObjectStore("meta").put(
            {
              deviceId: "fixturephone",
              hlc: { wall: 0, counter: 0 },
              cursor: previous.cursor,
              logId: previous.logId,
            },
            "device",
          );

          for (const stored of previous.events) events.put({ ...stored, tags: [] });

          const winner = previous.events.find(({ event }) => event.id === refused.id);
          events.put({ ...winner, event: refused, tags: [], rejected: "id-conflict" });

          for (const entry of offlineEvents) events.put({ event: entry, tags: [] });
        };
      });

      db.close();
    },
    {
      user: actorId,
      previous: snapshot,
      refused: localSet,
      offlineEvents: [localCorrection, unsharedSet, laterCorrection],
    },
  );

  await page.goto(`/vigla/training/session/${sessionId}`);
  const sets = page.locator("section").filter({ has: page.getByRole("heading", { name: "Sets" }) });
  await expect(sets.getByRole("button", { name: /Push-ups.*11 reps/ })).toBeVisible();
  await expect(sets.getByRole("button", { name: /Push-ups.*9 reps.*edited/ })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: 2 refused");
  await syncStatus(page).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Not synced" })).toBeVisible();
  await expect(sheet.getByText(/Push-ups · 99 reps/)).toBeVisible();
  await expect(sheet.getByText(/Push-ups · 3 reps/)).toBeVisible();
  await expect(sheet.getByText("another entry was kept")).toHaveCount(2);
  await expect(sheet.getByText("Device recove")).toHaveCount(0);

  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/vigla/sync")),
    sheet.getByRole("button", { name: "Sync now" }).click(),
  ]);
  await expect(sheet.getByRole("button", { name: "Sync now" })).toBeEnabled();

  const peerPull = await page.request.post("/api/vigla/sync", {
    headers: { Origin: baseURL! },
    data: { expectedUserId: actorId, cursor: 0, build: "test", push: [] },
  });

  expect(peerPull.ok()).toBe(true);
  const { events }: { events: { event: ReturnType<typeof event> }[] } = await peerPull.json();
  const logged = events.filter(({ event }) => event.type === "training.set-logged");
  expect(logged.map(({ event }) => event.payload)).toEqual([
    accepted.payload,
    peerSet.payload,
    localSet.payload,
  ]);
  expect(logged[2]!.event.id).not.toBe(localSet.id);
  expect(logged[2]!.event.occurredAt).toBe(localSet.occurredAt);
  expect(events.map(({ event }) => event.payload)).not.toContainEqual(localCorrection.payload);
});

test("Vigla records a test day, works offline and syncs a correction to another device", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );
  test.setTimeout(90_000);

  const email = `vigla-${randomUUID()}@example.test`;
  const laptop = await browser.newContext({ viewport: { width: 375, height: 812 } });

  try {
    const page = await laptop.newPage();
    await signIn(page, email, "Vera");

    // The presets are seeded once the first sync confirms an empty log.
    await page.getByRole("button", { name: "Set targets" }).click();
    await expect(page.getByRole("button", { name: "Set target: Horse stance hold" })).toBeVisible();

    for (const [track, target] of [
      ["Deep squat form", "10"],
      ["Max hang", "60"],
      ["Max pull-ups", "12"],
    ] as const)
      await setTarget(page, track, target);

    await expectNoHorizontalScroll(page);

    await page.getByRole("link", { name: "Today" }).click();
    // Starting asks first; Not yet leaves the week open.
    await page.getByRole("button", { name: "Start test day…" }).click();
    await page.getByRole("button", { name: "Not yet" }).click();
    await startTestDay(page);

    // The first test opens with its heading focused, like every later one.
    await expect(page.getByRole("heading", { name: "Deep squat form" })).toBeFocused();

    for (const group of await page.locator(".o3").all())
      await group.getByRole("button").last().click();
    await page.getByRole("button", { name: "Save & next" }).click();

    // The next test starts at its top with its heading focused.
    await expect(page.getByRole("heading", { name: "Max hang" })).toBeFocused();
    // A typed time is recorded as typed, even while the stopwatch runs.
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.getByRole("button", { name: "Enter time" }).click();
    await page.getByLabel("Result in seconds").fill("42");
    // The attempt survives a reload.
    await page.reload();
    await expect(page.getByLabel("Result in seconds")).toHaveValue("42");
    await page.getByRole("button", { name: "Save & next" }).click();

    await expect(page.getByRole("heading", { name: "Max pull-ups" })).toBeFocused();
    await expectNoHorizontalScroll(page);
    // Reps start empty, so finishing without any is refused; they can be typed and counted.
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByRole("alert")).toContainText("Enter the reps");
    await page.getByLabel("Reps").fill("6");

    for (let rep = 0; rep < 2; rep++) await page.getByRole("button", { name: "+1 rep" }).click();
    await expect(page.getByLabel("Reps")).toHaveValue("8");
    await page.getByRole("button", { name: "Finish" }).click();

    await expect(page.getByRole("heading", { name: /^Test day, / })).toBeVisible();
    await expect(page.getByRole("row", { name: /Max hang/ })).toContainText("target 60");
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Complete test day" }).click();
    await expect(page.getByText("Test day completed")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Next test / })).toBeVisible();
    // One test day per test week: no second or early test day is offered.
    await expect(page.getByRole("button", { name: /^Start test day/ })).toHaveCount(0);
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

    // The weekly email is off by default; switching it on is a change like any other.
    await page.goto("/vigla/manage");
    const weeklyEmail = page.getByRole("switch", { name: "Weekly email" });
    await expect(weeklyEmail).not.toBeChecked();
    await weeklyEmail.click();
    await expect(weeklyEmail).toBeChecked();
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Offline · 2 unsynced");
    // Last week's email is only sent when asked for.
    await page.getByRole("button", { name: "Send now" }).click();
    await expect(page.getByText("Send last week's email now?")).toHaveCount(0);
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Offline · 3 unsynced");
    await expectNoHorizontalScroll(page);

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

    await expect(other.getByRole("switch", { name: "Weekly email" })).toBeChecked();
    await phone.close();

    // The worker's scope is /vigla/; sibling apps stay uncontrolled.
    await page.goto("/vortoj/");
    await expect(page.getByLabel("Email address").or(page.getByText(/Account:/))).toBeVisible();
    expect(await page.evaluate(() => navigator.serviceWorker.controller === null)).toBe(true);
  } finally {
    await laptop.close();
  }
});

test("Vigla keeps a discarded session out of history after an offline set syncs", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );

  const email = `vigla-${randomUUID()}@example.test`;
  await signIn(page, email, "Vera");
  await page.getByRole("link", { name: "Training" }).click();
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await expect(page.getByText(/^Session running since /)).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");

  const phone = await browser.newContext();

  try {
    const other = await phone.newPage();

    await signIn(other, email);
    await other.getByRole("button", { name: "Continue session" }).click();
    await other.getByRole("button", { name: "Exercise: Choose exercise" }).click();

    const picker = other.getByRole("dialog", { name: "Choose exercise" });
    await picker.getByRole("button", { name: "Push-ups reps", exact: true }).click();
    await phone.setOffline(true);
    await other.getByLabel("Reps", { exact: true }).fill("8");
    await other.getByRole("button", { name: "Save set", exact: true }).click();
    await expect(other.getByText("Set 1 saved")).toBeVisible();
    await expect(syncStatus(other)).toHaveAccessibleName("Sync status: Offline · 1 unsynced");

    await page.getByRole("button", { name: "Discard…", exact: true }).click();
    await page.getByRole("button", { name: "Discard session", exact: true }).click();
    await expect(page.getByText("Session discarded")).toBeVisible();
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced");
    await expect(page.getByText("No training logged yet.")).toBeVisible();

    await phone.setOffline(false);
    await expect(syncStatus(other)).toHaveAccessibleName("Sync status: Synced");
    await expect(other.getByRole("button", { name: "Start session", exact: true })).toBeVisible();
    await other.getByRole("link", { name: "Training" }).click();
    await expect(other.getByText("No training logged yet.")).toBeVisible();

    await syncStatus(page).click();
    const sheet = page.getByRole("dialog", { name: "Sync" });
    await Promise.all([
      page.waitForResponse(
        (response) => response.url().endsWith("/api/vigla/sync") && response.ok(),
      ),
      sheet.getByRole("button", { name: "Sync now" }).click(),
    ]);
    await expect(sheet.getByRole("button", { name: "Sync now" })).toBeEnabled();
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByText("No training logged yet.")).toBeVisible();
  } finally {
    await phone.close();
  }
});

test("Vigla logs training, corrects and retires, and recovers from an expired session", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );
  test.setTimeout(90_000);

  const email = `vigla-${randomUUID()}@example.test`;
  await signIn(page, email, "Tom");
  await page.getByRole("button", { name: "Set targets" }).click();

  for (const [track, target] of [
    ["Deep squat form", "10"],
    ["Max hang", "60"],
  ] as const)
    await setTarget(page, track, target);

  // An exercise pays fully onto one goal and half onto another; "primary" shows as full.
  // Exercises live under Training.
  await page.getByRole("link", { name: "Training" }).click();
  await page.getByRole("button", { name: "Exercises" }).click();
  await page.getByRole("button", { name: "+ Add exercise" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Scapular pulls");
  await sheet.getByRole("combobox", { name: "Max hang" }).selectOption("primary");
  await sheet.getByRole("combobox", { name: "Deep squat form" }).selectOption("secondary");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: /Scapular pulls/ }).click();
  await sheet.getByLabel("Name").fill("Scap pulls");
  // Closing with a change asks first; Keep editing returns to the form.
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet.getByText("Discard your changes?")).toBeVisible();
  await sheet.getByRole("button", { name: "Keep editing" }).click();
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: /Scap pulls Needs: Floor only Hang · full Squat form · half/,
    }),
  ).toBeVisible();

  // A live session: Start writes the start now, each set is saved on its own.
  await page.getByRole("link", { name: "Training" }).click();
  // A double tap starts one session.
  await page.getByRole("button", { name: "Start session" }).dblclick();
  await expect(page.getByText(/^Session running since \d\d:\d\d$/)).toBeVisible();

  // Before the first set, focus and equipment are open above the set; focus narrows
  // the picker.
  const focusHang = page
    .getByRole("group", { name: "Session focus" })
    .getByRole("button", { name: "Hang" });

  await expect(page.getByRole("heading", { name: "Today I have…" })).toBeVisible();
  await focusHang.click();
  await expect(focusHang).toHaveAttribute("aria-pressed", "true");
  // Assistance chosen before the exercise stays when the exercise is picked.
  await page.getByRole("button", { name: "Assistance instead of extra load" }).click();
  // The picker lists the focus goal's exercises; the exercise decides the unit.
  await page.getByRole("button", { name: "Exercise: Choose exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Choose exercise" });
  await expect(picker.getByRole("heading", { name: "Max hang" })).toBeVisible();
  await expect(picker.getByRole("heading", { name: "Max push-ups" })).toHaveCount(0);
  await picker.getByRole("button", { name: /^Scap pulls reps$/ }).click();
  await expect(page.getByLabel("Assistance, kg")).toBeVisible();
  await page.getByRole("button", { name: "Assistance instead of extra load" }).click();
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByLabel("Extra load, kg").fill("5");
  // Effort and note wait in a fold; reps ask for the reps left, one tap each.
  const repsLeft = page.getByRole("group", { name: "Reps left?" });
  await expect(repsLeft).toBeHidden();
  await page.getByText("More · reps left, note").click();
  await repsLeft.getByRole("button", { name: "2", exact: true }).click();
  await expect(repsLeft.getByRole("button", { name: "2", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // A second tap clears the optional answer.
  await repsLeft.getByRole("button", { name: "2", exact: true }).click();
  await expect(repsLeft.getByRole("button", { name: "2", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await repsLeft.getByRole("button", { name: "3", exact: true }).click();
  await page.getByLabel("Note").fill("slow");
  await page.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByText("Set 1 saved")).toBeVisible();
  // From the first set on, focus and equipment fold into one line above the set.
  const setup = page.getByText("Focus: Hang · No equipment set");
  await expect(setup).toBeVisible();
  await expect(focusHang).toBeHidden();
  // The next set starts compact again.
  await expect(repsLeft).toBeHidden();
  // The next set is open at once with the same exercise and load, ready for the reps.
  await expect(page.getByRole("button", { name: "Exercise: Scap pulls" })).toBeVisible();
  await expect(page.getByLabel("Extra load, kg")).toHaveValue("5");
  await expect(page.getByLabel("Reps", { exact: true })).toBeFocused();
  // Invalid input is explained, never saved.
  await page.getByLabel("Reps", { exact: true }).fill("15000");
  await page.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByRole("alert")).toContainText("Set 2: enter reps from 0 to 10000");
  await expect(page.locator(".toast.error.show")).toContainText("Set 2: enter reps");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Reps", { exact: true }).fill("6");
  await page.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByText("Set 2 saved")).toBeVisible();

  // The running session lives in the log and survives a reload, as does a set being
  // typed; a restored effort opens the fold.
  await page.getByLabel("Reps", { exact: true }).fill("4");
  await page.getByText("More · reps left, note").click();
  await repsLeft.getByRole("button", { name: "1", exact: true }).click();
  await page.reload();
  await expect(page.getByText(/^Session running since /)).toBeVisible();
  await expect(page.getByRole("heading", { name: /^2 sets · \d+ min$/ })).toBeVisible();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("4");
  await expect(repsLeft.getByRole("button", { name: "1", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Cancel asks before a typed set is lost.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/^Discard this set \(Scap pulls, 4 reps/)).toBeVisible();
  await page.getByRole("button", { name: "Keep" }).click();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("4");
  // The picker leads with recent exercises. Changing the exercise clears everything
  // typed for the previous one. A timed exercise starts with its stopwatch instead of
  // the amount, so no phone keyboard opens.
  await page.getByRole("button", { name: "Exercise: Scap pulls" }).click();
  await expect(picker.getByRole("heading", { name: "Recent" })).toBeVisible();
  await picker.getByRole("button", { name: /^Dead hang seconds$/ }).click();
  await expect(page.getByLabel("Seconds", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Start stopwatch" })).toBeFocused();
  await expect(page.getByLabel("Extra load, kg")).toHaveValue("");
  // A timed set asks for an effort word instead, with nothing chosen yet.
  const effort = page.getByRole("group", { name: "Effort" });
  await expect(effort.getByRole("button")).toHaveText(["max", "hard", "medium", "easy"]);
  await expect(effort.getByRole("button", { pressed: true })).toHaveCount(0);
  // A number pad has no minus: a button makes the load assistance.
  await page.getByRole("button", { name: "Assistance instead of extra load" }).click();
  await page.getByLabel("Assistance, kg").fill("10");
  // A timed set can use a stopwatch, with a few seconds to get into position; stopping
  // it fills the seconds.
  await page.getByRole("button", { name: "Start stopwatch" }).click();
  await expect(page.getByRole("timer", { name: "Set stopwatch" })).toHaveText(/^Starts in \d$/);
  await page.getByRole("button", { name: "Start now stopwatch" }).click();
  await expect(page.getByRole("timer", { name: "Set stopwatch" })).not.toHaveText("00:00.0");
  await page.getByRole("button", { name: "Stop stopwatch" }).click();
  await expect(page.getByLabel("Seconds", { exact: true })).toHaveValue(/^\d+(\.\d)?$/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/^Discard this set \(Dead hang, .* s, -10 kg\)/)).toBeVisible();
  await page.getByRole("button", { name: "Discard set", exact: true }).click();
  // A saved set can still be corrected.
  await page.getByRole("button", { name: /^2\. Scap pulls/ }).click();
  await expect(sheet.getByRole("group", { name: "Reps left?" })).toBeHidden();
  await sheet.getByLabel("Reps", { exact: true }).fill("8");
  await sheet.getByRole("button", { name: "Save correction" }).click();
  await expect(
    page.getByRole("button", { name: /^2\. Scap pulls 8 reps · \+5 kg · edited$/ }),
  ).toBeVisible();
  // Finishing with a half-entered set, here only the reps left, asks next to Finish.
  await page.getByRole("button", { name: "+ Add set" }).click();
  await page.getByText("More · reps left, note").click();
  await repsLeft.getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect(page.getByText(/^Set 3 is not saved \(Scap pulls, 5 kg, 2 left\)/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save set and finish" })).toBeVisible();
  await page.getByRole("button", { name: "Discard set and finish" }).click();
  await expect(page.getByText(/^Session finished · \d+ min$/)).toBeVisible();

  const session = page.locator(".sess");
  await expect(session).toContainText(/\d+ min/);
  await expect(session).toContainText("Scap pulls");
  await expect(session).toContainText("3 left");
  await expect(session).toContainText("edited");

  // A finished session opens from the history; its sets are corrected or voided there.
  await page.getByRole("link", { name: /show sets$/ }).click();
  await page.getByRole("button", { name: /^1\. Scap pulls/ }).click();
  // Its effort and note open the fold in the correction.
  await expect(
    sheet
      .getByRole("group", { name: "Reps left?" })
      .getByRole("button", { name: "3", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByLabel("Note")).toHaveValue("slow");
  await sheet.getByRole("button", { name: "Void set…" }).click();
  await expect(sheet).toContainText("Void Scap pulls, 8 reps · +5 kg · 3 left?");
  await sheet.getByRole("button", { name: "Void set", exact: true }).click();
  await expect(page.getByText("Set voided")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^1\. Scap pulls .* 8 reps · \+5 kg · edited$/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^2\. / })).toHaveCount(0);
  // A forgotten set is added to the finished session, at its end.
  await page.getByRole("button", { name: "+ Add set" }).click();
  await expect(page.getByLabel("Reps", { exact: true })).toBeFocused();
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Save set" }).click();
  await expect(page.getByText("Set 2 added")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^2\. Scap pulls .* 5 reps · \+5 kg$/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();

  // A past session is still logged at once, with its length.
  await page.getByRole("button", { name: "Log past session" }).click();
  await page.getByLabel("Minutes").fill("25");
  await page.getByRole("button", { name: "Set 1 exercise: Choose exercise" }).click();
  // A search ranks names that start with it first.
  await picker.getByLabel("Search").fill("push");
  await expect(picker.locator(".ex-row b").first()).toHaveText(/^Push/);
  await expect(picker.locator(".ex-row b").last()).not.toHaveText(/^Push/);
  await picker.getByRole("button", { name: /^Push-ups reps$/ }).click();
  await page.getByLabel("Reps", { exact: true }).fill("20");
  await page.getByText("More · reps left, note").click();
  await repsLeft.getByRole("button", { name: "0", exact: true }).click();
  // The form survives a reload until it is saved or discarded.
  await page.reload();
  await expect(page.getByLabel("Minutes")).toHaveValue("25");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("20");
  await expect(page.getByRole("button", { name: "Set 1 exercise: Push-ups" })).toBeVisible();
  await expect(repsLeft.getByRole("button", { name: "0", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Save session" }).click();
  await expect(page.getByText("Session with 1 set saved")).toBeVisible();
  await expect(session.filter({ hasText: "Push-ups" })).toContainText("25 min");
  await expect(session.filter({ hasText: "Push-ups" })).toContainText("0 left");
  await page.getByRole("button", { name: /, training$/ }).click();
  await expect(page.getByRole("heading", { name: "Selected day" })).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Distribution" }).click();
  // Full sets count 1, half ones 0.5; the voided set no longer counts, the added one does.
  await expect(page.locator(".bar").filter({ hasText: "Max hang" }).locator(".hd b")).toHaveText(
    "2",
  );
  await expect(
    page.locator(".bar").filter({ hasText: "Deep squat form" }).locator(".hd b"),
  ).toHaveText("1");

  await page.getByRole("link", { name: "Today" }).click();
  // A double tap starts one test day; a second one would stay open after completing.
  await startTestDay(page, "dblclick");
  await expect(page.getByRole("heading", { name: "Deep squat form" })).toBeVisible();

  for (const group of await page.locator(".o3").all())
    await group.getByRole("button").first().click();
  await page.getByRole("button", { name: "Save & next" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("timer", { name: "Stopwatch" })).not.toHaveText("00:00.0");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  // The summary opens a single test to change it and returns there. A stopwatch
  // result reopens as a typed time, never as a stopwatch to resume.
  await page.getByRole("button", { name: "2. Max hang" }).click();
  await expect(page.getByRole("heading", { name: "Max hang" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Enter time" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Result in seconds")).toHaveValue(/^\d+(\.\d)?$/);
  await page.getByLabel("Result in seconds").fill("30");
  await page.getByRole("button", { name: "Save & back to summary" }).click();
  await expect(page.getByRole("heading", { name: /^Test day, / })).toBeFocused();
  // An edit of a recorded test survives a reload; Cancel drops it.
  await page.getByRole("button", { name: "1. Deep squat form" }).click();
  const heels = page.getByRole("button", { name: "Heels stay down: 2 yes" });
  await heels.click();
  await page.reload();
  await expect(heels).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("row", { name: /^1\. Deep squat form .*target \d+ 0 / }),
  ).toBeVisible();
  await expect(page.getByRole("row", { name: /^2\. Max hang .*target \d+ 30 s/ })).toBeVisible();
  await page.getByRole("button", { name: "Complete test day" }).click();
  await expect(
    page.getByRole("heading", { name: /^Next test week: .* \(in 4 weeks\)$/ }),
  ).toBeVisible();

  // A new cadence applies from this week on and counts from the counted test week.
  await page.getByRole("link", { name: "Manage" }).click();
  const cadence = page.getByRole("combobox", { name: "Test week every" });
  await cadence.focus();
  await expect(cadence).not.toHaveCSS("box-shadow", "none");
  await expect(cadence).toHaveCSS("padding-right", "32px");
  await cadence.selectOption("6");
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

  // Retire the target as reached; it moves to the earlier targets, and the goal keeps
  // its headline.
  await page.getByRole("button", { name: "Edit target" }).click();
  await sheet.getByRole("button", { name: "Retire target…" }).click();
  await sheet.getByRole("button", { name: "Reached" }).click();
  await expect(page.getByRole("heading", { name: "Earlier targets" })).toBeVisible();
  await expect(page.locator(".big")).toContainText("2");
  await expect(page.getByRole("button", { name: "Set target" })).toBeVisible();

  // Void a mistyped result; the goal has no result left.
  await page.goto("/vigla/goal/preset:max-hang");
  await expect(page.getByText("Scap pulls")).toBeVisible();
  await page.getByRole("button", { name: /^Correct .* result$/ }).click();
  await sheet.getByRole("button", { name: "Void result…" }).click();
  await sheet.getByLabel("Reason (optional)").fill("wrong grip");
  await sheet.getByRole("button", { name: "Void result", exact: true }).click();
  await expect(page.getByText("No results yet")).toBeVisible();

  // A mistyped target is deleted rather than retired.
  await page.getByRole("button", { name: "Edit target" }).click();
  await sheet.getByRole("button", { name: "Delete target…" }).click();
  await sheet.getByRole("button", { name: "Delete target", exact: true }).click();
  await expect(page.getByRole("button", { name: "Set target" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

  // A rejected session keeps local changes and syncs them after signing in again.
  await context.clearCookies();
  await page.getByRole("link", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Set target: Max pull-ups" }).click();
  await page.getByLabel(/^Target(:| \()/).fill("15");
  await page.getByRole("dialog").getByRole("button", { name: "Set target", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Your session has ended");
  await signIn(page, email);
  await page.getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("button", { name: "Edit target: Max pull-ups" })).toBeVisible();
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
  await page.getByRole("button", { name: "Set target: Max push-ups" }).click();
  await page.getByLabel(/^Target(:| \()/).fill("30");
  await page.getByRole("dialog").getByRole("button", { name: "Set target", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("signed in to another account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  await page.getByLabel("Sign-in code").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("button", { name: "Edit target: Max push-ups" })).toBeVisible();
  await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("Vigla adds custom goals, filters exercises by today's equipment and tests only goals with a target", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );
  test.setTimeout(90_000);

  const context = await browser.newContext({ viewport: { width: 320, height: 640 } });

  try {
    const page = await context.newPage();
    await signIn(page, `vigla-${randomUUID()}@example.test`, "Ida");
    await page.getByRole("link", { name: "Manage" }).click();
    await expect(page.getByRole("button", { name: "Set target: Horse stance hold" })).toBeVisible();
    const sheet = page.getByRole("dialog");

    // A custom goal is defined first, then its target is set in the goal sheet.
    await page.getByRole("button", { name: "+ Add goal" }).click();
    await sheet.getByLabel("Name").fill("L-sit");
    await sheet.getByRole("combobox", { name: "Measured as" }).selectOption("duration");
    await sheet.getByLabel("Test protocol").fill("Parallettes, legs straight, time to first drop.");
    await sheet.getByRole("button", { name: "Add goal", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "L-sit target" })).toBeVisible();
    await sheet.getByLabel("Target (s)").fill("20");
    await sheet.getByRole("button", { name: "Set target", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit target: L-sit" })).toBeVisible();
    await expect(page.getByText("target 20 s")).toBeVisible();

    // A score goal's slider runs to twice the number of criteria; it stays without a target.
    await page.getByRole("button", { name: "+ Add goal" }).click();
    await sheet.getByLabel("Name").fill("Bridge");
    await sheet.getByRole("combobox", { name: "Measured as" }).selectOption("score");
    await sheet.getByLabel("Criterion 1", { exact: true }).fill("Straight arms");
    await sheet.getByRole("button", { name: "+ Add criterion" }).click();
    await sheet.getByLabel("Criterion 2", { exact: true }).fill("Hips over hands");
    await expect(sheet).toContainText("from 1 to 4 points");
    await expectNoHorizontalScroll(page);
    await sheet.getByRole("button", { name: "Add goal", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Bridge target" })).toContainText("of 4 points");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Set target: Bridge" })).toBeVisible();

    // Every exercise needs a goal; equipment groups are all of, one of each.
    await page.getByRole("link", { name: "Training" }).click();
    await page.getByRole("button", { name: "Exercises" }).click();
    await page.getByRole("button", { name: "+ Add exercise" }).click();
    await sheet.getByLabel("Name").fill("Box L-sit");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet.getByRole("alert")).toContainText("Link at least one goal");
    await sheet.getByRole("combobox", { name: "L-sit" }).selectOption("primary");
    await sheet
      .getByRole("group", { name: "Sets record" })
      .getByRole("button", { name: "Seconds" })
      .click();
    await sheet.getByRole("button", { name: "+ Add requirement" }).click();
    await sheet
      .getByRole("group", { name: "Requirement 1: one of" })
      .getByRole("button", { name: "Box, bench or chair" })
      .click();
    await expectNoHorizontalScroll(page);
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /Box L-sit Needs: Box, bench or chair L-sit · full/ }),
    ).toBeVisible();

    // Own equipment, then a preset of it.
    await page.getByRole("link", { name: "Manage" }).click();
    await page.getByRole("button", { name: "+ Add equipment" }).click();
    await sheet.getByRole("combobox", { name: "Kind" }).selectOption("pull-up-bar");
    await expect(sheet.getByLabel("Name")).toHaveValue("Pull-up bar");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "+ Add equipment" }).click();
    await sheet.getByRole("combobox", { name: "Kind" }).selectOption("kettlebell");
    await sheet.getByLabel("Weight, kg (optional)").fill("12");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: /Kettlebell · 12 kg/ })).toBeVisible();
    await page.getByRole("button", { name: "+ Add preset" }).click();
    await sheet.getByLabel("Name").fill("Park");
    await sheet.getByRole("checkbox", { name: "Pull-up bar" }).check();
    await sheet.getByRole("button", { name: "Save preset" }).click();
    await expect(page.getByRole("button", { name: /Park Pull-up bar/ })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Today I have…: a preset filters the exercise list, single items add to it.
    await page.getByRole("link", { name: "Training" }).click();
    await page.getByRole("button", { name: "Exercises" }).click();
    const status = page.locator(".filter-status");
    const list = page.locator(".ex-row b");
    await expect(status).toHaveText(/^No filter: all \d+ exercises shown$/);

    // Floor only keeps exercises that need nothing; a second tap clears it.
    const floor = page
      .getByRole("group", { name: "Equipment today" })
      .getByRole("button", { name: "Floor only" });

    await floor.click();
    await expect(status).toHaveText(/^Floor only: \d+ shown, \d+ hidden$/);
    await expect(list.filter({ hasText: /^Push-ups$/ })).toBeVisible();
    await expect(list.filter({ hasText: /^Pull-ups$/ })).toHaveCount(0);
    await floor.click();
    await expect(status).toHaveText(/^No filter: /);
    await page
      .getByRole("group", { name: "Equipment presets" })
      .getByRole("button", { name: "Park" })
      .click();
    await expect(status).toHaveText(/^Filtered by Park: \d+ shown, \d+ hidden$/);
    await expect(list.filter({ hasText: /^Pull-ups$/ })).toBeVisible();
    await expect(list.filter({ hasText: /^Goblet squat$/ })).toHaveCount(0);
    await expect(list.filter({ hasText: /^Box L-sit$/ })).toHaveCount(0);
    await page
      .getByRole("group", { name: "Equipment today" })
      .getByRole("button", { name: "Kettlebell · 12 kg" })
      .click();
    await expect(status).toHaveText(/^Filtered: \d+ shown, \d+ hidden$/);
    await expect(list.filter({ hasText: /^Goblet squat$/ })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // The selection is stored as an event and survives a reload.
    await page.reload();
    await expect(status).toHaveText(/^Filtered: /);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(status).toHaveText(/^No filter: /);

    // Today starts a session at once. Focused on L-sit with the Park equipment, the
    // picker offers only fitting exercises.
    await page.getByRole("link", { name: "Today" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page).toHaveURL(/\/vigla\/training\/log$/);
    // Before the first set, focus and equipment come first, open above the set.
    await expect(page.getByRole("button", { name: "Save set" })).toBeVisible();
    await page
      .getByRole("group", { name: "Equipment presets" })
      .getByRole("button", { name: "Park" })
      .click();
    await page
      .getByRole("group", { name: "Session focus" })
      .getByRole("button", { name: "L-sit" })
      .click();
    await page.getByRole("button", { name: "Exercise: Choose exercise" }).click();
    const picker = page.getByRole("dialog", { name: "Choose exercise" });
    // Box L-sit needs a box, which Park lacks.
    await expect(picker.getByText("No exercise fits.")).toBeVisible();
    await picker.getByLabel("Search").fill("box l");
    // A search finds it anyway, apart from what fits.
    await expect(
      picker.getByRole("heading", { name: "Outside focus and today's equipment" }),
    ).toBeVisible();
    // The sheet keeps its height, so the search stays at the top with a single match.
    const search = picker.getByLabel("Search");

    // iOS zooms into a focused field with smaller text.
    await expect(search).toHaveCSS("font-size", "16px");
    const sheetTop = (await picker.boundingBox())!.y;

    expect(sheetTop).toBeLessThan(100);
    await picker.getByRole("button", { name: /^Box L-sit seconds$/ }).click();
    await expect(page.getByLabel("Seconds", { exact: true })).toBeVisible();
    await page.getByLabel("Seconds", { exact: true }).fill("12");
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Save set" }).click();
    await expect(page.getByRole("button", { name: /^1\. Box L-sit 12 s$/ })).toBeVisible();
    // Then they fold into one line, shown from the top with the next set below it; the
    // line expands in place, and a focus change still saves.
    const setup = page.getByText("Focus: L-sit · Park");

    await expect(setup).toBeInViewport();
    await expectAboveTabs(page, "Save set");
    await setup.click();
    await page
      .getByRole("group", { name: "Session focus" })
      .getByRole("button", { name: "Hang" })
      .click();
    await expect(page.getByText("Focus: L-sit, Hang · Park")).toBeVisible();
    await page.getByText("Focus: L-sit, Hang · Park").click();
    await expect(page.getByRole("group", { name: "Session focus" })).toBeHidden();

    // The next set stays at the top, clear of the tab bar, also after more sets.
    for (const [index, seconds] of ["10", "9", "8"].entries()) {
      await page.getByLabel("Seconds", { exact: true }).fill(seconds);
      await page.getByRole("button", { name: "Save set" }).click();
      await expect(
        page.getByRole("button", { name: `${index + 2}. Box L-sit ${seconds} s` }),
      ).toBeVisible();
    }

    await expectAboveTabs(page, "Save set");
    await expect(page.getByText("Earlier sets (1)")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Finish session" }).click();
    await expect(page.getByText(/^Session finished · /)).toBeVisible();
    await expectNoHorizontalScroll(page);

    // The test day covers the custom goal with a target, not the one without.
    await page.getByRole("link", { name: "Today" }).click();
    await startTestDay(page);
    await expect(page.getByRole("heading", { name: "L-sit" })).toBeFocused();
    // On a 320 × 640 phone the stopwatch's Start is in view without scrolling.
    const start = await page.getByRole("button", { name: "Start", exact: true }).boundingBox();
    const foot = await page.locator(".foot").boundingBox();
    expect(start!.y + start!.height, "Start is above Skip and Finish").toBeLessThanOrEqual(foot!.y);
    await page.getByRole("button", { name: "Enter time" }).click();
    await page.getByLabel("Result in seconds").fill("12");
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByRole("heading", { name: /^Test day, / })).toBeVisible();
    await expect(page.getByText("Bridge")).toHaveCount(0);

    // An unfinished test day can be discarded; its week is free for a new one.
    await page.getByRole("button", { name: "Discard test day…" }).click();
    await page.getByRole("button", { name: "Discard test day", exact: true }).click();
    await expect(page.getByText("Test day discarded")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start test day…" })).toBeVisible();
    await expectNoHorizontalScroll(page);
  } finally {
    await context.close();
  }
});

test("Vigla drops its offline user after a sign-out elsewhere and removes device data on request", async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !localStackMode(baseURL ?? ""),
    "Vigla checks require the isolated local test auth mode",
  );
  test.setTimeout(90_000);

  const context = await browser.newContext();

  const viglaDatabases = (page: Page) =>
    page.evaluate(async () =>
      (await indexedDB.databases()).filter((database) => database.name?.startsWith("droch-vigla-")),
    );

  try {
    const page = await context.newPage();
    const email = `vigla-${randomUUID()}@example.test`;
    await signIn(page, email, "Una");
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });

    // Signing out in another app on this origin reaches the open Vigla tab.
    const other = await context.newPage();
    await other.goto("/vortoj/");
    await other.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("You signed out in another app");
    await other.close();

    // A plain sign-in keeps the log; removing refuses while a change is unsynced.
    await signIn(page, email);
    await page.getByRole("link", { name: "Manage" }).click();
    await context.setOffline(true);
    await page.getByRole("button", { name: "Set target: Max pull-ups" }).click();
    await page.getByLabel(/^Target(:| \()/).fill("12");
    await page.getByRole("dialog").getByRole("button", { name: "Set target", exact: true }).click();
    await page.getByRole("button", { name: "Sign out and remove this device's data…" }).click();
    await page.getByRole("button", { name: "Remove and sign out" }).click();
    await expect(page.getByRole("alert")).toContainText("1 change has not reached the server");
    expect(await viglaDatabases(page)).toHaveLength(1);

    await context.setOffline(false);
    await expect(syncStatus(page)).toHaveAccessibleName("Sync status: Synced", { timeout: 10_000 });
    await page.getByRole("button", { name: "Sign out and remove this device's data…" }).click();
    await page.getByRole("button", { name: "Remove and sign out" }).click();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect.poll(() => viglaDatabases(page)).toEqual([]);

    // The synced target comes back from the server with the next sign-in.
    await signIn(page, email);
    await page.getByRole("link", { name: "Manage" }).click();
    await expect(page.getByRole("button", { name: "Edit target: Max pull-ups" })).toBeVisible({
      timeout: 10_000,
    });
  } finally {
    await context.close();
  }
});
