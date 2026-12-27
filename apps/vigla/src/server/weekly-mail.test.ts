import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { connectDatabase, migrateDatabase } from "@repo/shared/database";
import type { Mail } from "@repo/shared/mail";
import { addDays, project, stampEvents, weeklyReport, type EventDraft } from "../domain/index.ts";
import { instantAt } from "./berlin-time.ts";
import { createRoutes } from "./index.ts";
import { scenarioEvents } from "./seed.ts";
import { createEventStore } from "./store.ts";
import { createUnsubscribeLinks, createWeeklyMailWorker } from "./weekly-mail.ts";
import { weeklyMailContent } from "./weekly-mail-content.ts";

const origin = "http://localhost:4000";
const secret = "s".repeat(64);
const monday = "2026-12-28";
const due = instantAt(monday, 8);
const minute = 60_000;
const hour = 60 * minute;
const cleanup: (() => void)[] = [];

afterEach(() => {
  vi.restoreAllMocks();

  for (const dispose of cleanup.splice(0)) dispose();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "vigla-mail-"));
  migrateDatabase(root, "vigla", resolve("migrations/vigla"));
  const connection = connectDatabase(root, "vigla");
  cleanup.push(() => {
    connection.close();
    rmSync(root, { recursive: true, force: true });
  });

  let clock = due - 24 * hour;
  let writes = 0;
  const now = () => clock;
  const store = createEventStore(connection.db, { now });
  const sent: Mail[] = [];
  const links = createUnsubscribeLinks(secret, origin);

  const send = vi.fn<(mail: Mail) => Promise<void>>(async (mail) => {
    sent.push(mail);
  });

  const deliveryAddress = (userId: string) => `${userId}@example.test`;

  return {
    store,
    sent,
    send,
    links,
    at(time: number) {
      clock = time;
    },
    write(userId: string, drafts: EventDraft[]) {
      const { events } = stampEvents(
        {
          state: { wall: 0, counter: 0 },
          deviceId: "phone001",
          now: clock + writes++,
          occurredAt: "2026-12-27T08:00:00+01:00",
        },
        userId,
        drafts,
      );

      expect(store.push(userId, events).rejected).toEqual([]);
    },
    worker: () =>
      createWeeklyMailWorker(connection.db, {
        store,
        send,
        deliveryAddress,
        unsubscribeLink: (userId) => links.link(userId),
        origin,
        now,
      }),
    routes: (keepWorker = false) => {
      const stops: (() => void | Promise<void>)[] = [];

      const routes = createRoutes({
        db: connection.db,
        origin,
        cookieName: "test",
        secureCookies: false,
        now,
        resolveUser: (token) => (token ? { id: token, name: "Vera" } : null),
        weeklyMail: { send, deliveryAddress, secret },
        registerCleanup: (stop) => stops.push(stop),
      });

      if (keepWorker) cleanup.unshift(...stops.map((stop) => () => void stop()));
      else for (const stop of stops) void stop();

      return routes;
    },
  };
}

const switchTo = (enabled: boolean): EventDraft[] => [
  { type: "mail.weekly-set", payload: { enabled } },
];

const scenario = (id: "test-week" | "overdue") =>
  scenarioEvents(id, { userId: randomUUID(), deviceId: "seed0001", now: due });

describe("weekly report", () => {
  it("compares last week with the week before and two test periods", () => {
    const report = weeklyReport(project(scenario("test-week")), monday);

    expect(report).toMatchObject({
      tests: 7,
      status: { kind: "due", week: monday },
      lastWeek: { sessions: 3, sets: 29, minutes: 102 },
      weekBefore: { sessions: 3, sets: 29, minutes: 102 },
      averageWeeks: 8,
      results: [],
    });
    // Two full dead hangs; five pull-up sets count half.
    expect(report.goals.find((row) => row.name === "Hang")).toEqual({
      name: "Hang",
      lastWeek: 4.5,
      weekBefore: 4.5,
      average: 4.5,
      lastTrained: null,
    });
  });

  it("averages only the weeks since training started", () => {
    const early = addDays(monday, -7 * 5);
    const events = scenario("test-week").filter((event) => event.occurredAt < early);
    const report = weeklyReport(project(events), early);

    expect(report.averageWeeks).toBe(3);
    expect(report.goals.find((row) => row.name === "Hang")?.average).toBe(4.5);
  });

  it("names the last training day of a goal without sets last week", () => {
    const report = weeklyReport(project(scenario("test-week")), addDays(monday, 7));

    expect(report.lastWeek).toEqual({ sessions: 0, sets: 0, minutes: 0 });
    expect(report.goals.find((row) => row.name === "Hang")).toMatchObject({
      lastWeek: 0,
      weekBefore: 4.5,
      average: 3.9,
      lastTrained: { date: "2026-12-21" },
    });
  });

  it("lists start, latest and target only after a week with a test day", () => {
    const after = addDays(monday, -7 * 3);
    const events = scenario("test-week").filter((event) => event.occurredAt < after);
    const report = weeklyReport(project(events), after);
    const hang = report.results.find((row) => row.name === "Hang");

    expect(report.results).toHaveLength(7);
    expect([hang?.baseline?.value, hang?.latest?.value, hang?.goal.target]).toEqual([32, 38, 60]);
    expect(weeklyReport(project(events), addDays(after, 7)).results).toEqual([]);
  });
});

describe("weekly email content", () => {
  const links = { app: `${origin}/vigla/`, unsubscribe: `${origin}/u?user=1&token=2` };

  it("says the same in plain text and HTML", () => {
    const mail = weeklyMailContent(weeklyReport(project(scenario("test-week")), monday), links);

    expect(mail.subject).toBe("Vigla: 3 sessions, 29 sets last week");
    expect(mail.text).toContain("Test week: this week\n7 goals to test by Sunday 3 January.");
    expect(mail.text).toContain("Last week: 3 sessions, 29 sets, 1h 42m");
    expect(mail.text).toContain("Hang: 4.5 / 4.5 / 4.5");
    expect(mail.html).toContain("Average, 8 weeks");
    expect(mail.html).toContain("user=1&amp;token=2");
    expect(mail.headers?.["List-Unsubscribe"]).toBe(`<${links.unsubscribe}>`);
  });

  it("states an overdue test and escapes goal names", () => {
    const report = weeklyReport(project(scenario("overdue")), monday);

    const mail = weeklyMailContent(
      { ...report, goals: [{ ...report.goals[0]!, name: "<b>Handstand</b>" }] },
      links,
    );

    expect(mail.text).toContain("Test: overdue since week of 14 December");
    expect(mail.html).toContain("&lt;b&gt;Handstand&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>Handstand");
  });
});

describe("weekly email delivery", () => {
  it("sends once on Monday at 08:00 Berlin time, also across a restart", async () => {
    const f = fixture();
    const [anna, ben, cleo] = [randomUUID(), randomUUID(), randomUUID()];
    f.write(anna, switchTo(true));
    f.write(ben, [...switchTo(true), ...switchTo(false)]);
    f.write(cleo, [{ type: "equipment.removed", payload: { equipmentId: "q" } }]);

    const worker = f.worker();
    f.at(due - 1);
    await worker.run();
    expect(f.sent).toEqual([]);

    f.at(due);
    await worker.run();
    await worker.run();
    await f.worker().run();
    expect(f.sent.map((mail) => mail.to)).toEqual([`${anna}@example.test`]);

    f.at(instantAt(addDays(monday, 7), 8));
    await worker.run();
    expect(f.sent).toHaveLength(2);
  });

  it("starts next Monday for someone who switches it on after 08:00", async () => {
    const f = fixture();
    f.at(due + minute);
    f.write(randomUUID(), switchTo(true));
    await f.worker().run();
    expect(f.sent).toEqual([]);
    f.at(instantAt(addDays(monday, 7), 8));
    await f.worker().run();
    expect(f.sent).toHaveLength(1);
  });

  it("catches up after a short outage but drops a mail that is days late", async () => {
    const f = fixture();
    f.write(randomUUID(), switchTo(true));
    f.at(due + 49 * hour);
    await f.worker().run();
    expect(f.sent).toEqual([]);
    f.at(due + 20 * hour);
    await f.worker().run();
    expect(f.sent).toHaveLength(1);
  });

  it("retries a failed delivery later without repeating it for others", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = fixture();
    f.write(randomUUID(), switchTo(true));
    f.write(randomUUID(), switchTo(true));
    f.send.mockRejectedValueOnce(new Error("Email delivery failed"));

    const worker = f.worker();
    f.at(due);
    await worker.run();
    expect(f.sent).toHaveLength(1);
    f.at(due + minute);
    await worker.run();
    expect(f.sent).toHaveLength(1);
    f.at(due + 5 * minute);
    await worker.run();
    expect(new Set(f.sent.map((mail) => mail.to)).size).toBe(2);
    expect(f.sent).toHaveLength(2);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe("last week's email on request", () => {
  const request: EventDraft[] = [{ type: "mail.last-week-requested", payload: {} }];

  it("sends once per request on any day, only while the email is on", async () => {
    const f = fixture();
    const [anna, ben] = [randomUUID(), randomUUID()];
    f.at(due + 4 * 24 * hour);
    f.write(anna, [...switchTo(true), ...request]);
    f.write(ben, request);

    const worker = f.worker();
    await worker.run();
    await f.worker().run();
    expect(f.sent.map((mail) => mail.to)).toEqual([`${anna}@example.test`]);

    f.at(due + 4 * 24 * hour + minute);
    f.write(anna, request);
    await worker.run();
    expect(f.sent).toHaveLength(2);
  });

  it("replaces the Monday email when requested just before it", async () => {
    const f = fixture();
    f.at(due - hour);
    f.write(randomUUID(), [...switchTo(true), ...request]);
    const worker = f.worker();
    await worker.run();
    f.at(due);
    await worker.run();
    expect(f.sent).toHaveLength(1);
    // The next Monday comes as usual.
    f.at(instantAt(addDays(monday, 7), 8));
    await worker.run();
    expect(f.sent).toHaveLength(2);
  });

  it("ignores more than ten requests a day", async () => {
    const f = fixture();
    const anna = randomUUID();
    const start = due + 72 * hour;
    f.at(start);
    f.write(anna, switchTo(true));
    const worker = f.worker();

    for (let index = 1; index <= 12; index++) {
      f.at(start + index * minute);
      f.write(anna, request);
      await worker.run();
    }

    expect(f.sent).toHaveLength(10);
  });

  it("sends as soon as the request is synced", async () => {
    const f = fixture();
    const anna = randomUUID();
    const routes = f.routes(true);

    const { events } = stampEvents(
      {
        state: { wall: 0, counter: 0 },
        deviceId: "phone001",
        now: due - 24 * hour,
        occurredAt: "2026-12-27T08:00:00+01:00",
      },
      anna,
      [...switchTo(true), ...request],
    );

    const response = await routes.request("/sync", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", Cookie: `test_auth=${anna}` },
      body: JSON.stringify({ expectedUserId: anna, cursor: 0, push: events, build: "test" }),
    });

    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(f.sent).toHaveLength(1));
  });
});

describe("weekly email unsubscribe", () => {
  const path = (link: string) => link.replace(`${origin}/api/vigla`, "");

  it("asks on opening the link and switches off on the post", async () => {
    const f = fixture();
    const user = randomUUID();
    // The device's clock runs ahead; the unsubscribe must still win.
    f.at(due + hour);
    f.write(user, switchTo(true));
    f.at(due);
    const routes = f.routes();
    const link = path(f.links.link(user));

    expect(await (await routes.request(link)).text()).toContain('<form method="post"');
    expect(project(f.store.all(user)).weeklyMail).toBe(true);

    // Mail apps post without an Origin header or a session.
    expect((await routes.request(link, { method: "POST" })).status).toBe(200);
    expect((await routes.request(link, { method: "POST" })).status).toBe(200);
    expect(project(f.store.all(user)).weeklyMail).toBe(false);
    expect(f.store.all(user)).toHaveLength(2);
  });

  it("refuses a link signed for another user", async () => {
    const f = fixture();
    const [anna, ben] = [randomUUID(), randomUUID()];
    f.write(anna, switchTo(true));
    const forged = path(f.links.link(ben)).replace(ben, anna);

    expect((await f.routes().request(forged, { method: "POST" })).status).toBe(400);
    expect(project(f.store.all(anna)).weeklyMail).toBe(true);
  });
});
