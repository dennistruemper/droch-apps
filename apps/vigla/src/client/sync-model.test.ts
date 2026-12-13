import { describe, expect, it } from "vitest";
import { backoffDelay, init, update, type Model, type SyncOutcome } from "./sync-model.ts";

const synced = (extra: Partial<Extract<SyncOutcome, { kind: "synced" }>> = {}): SyncOutcome => ({
  kind: "synced",
  pulled: 0,
  acknowledged: 0,
  rejected: [],
  waiting: [],
  serverTime: 1000,
  ...extra,
});

/** The first sync once the device log opened, or a later one from `model`. */
function syncing(model?: Model) {
  return model
    ? update(model, { kind: "trigger", reason: "start" })
    : update(init(), { kind: "store-opened" });
}

describe("sync model", () => {
  it("coalesces duplicate triggers into one follow-up round", () => {
    const first = syncing();
    expect(first.commands).toEqual([{ kind: "sync", requestId: 1 }]);
    const duplicate = update(first.model, { kind: "trigger", reason: "append" });
    const again = update(duplicate.model, { kind: "trigger", reason: "visible" });
    expect(duplicate.commands).toEqual([]);
    expect(again.commands).toEqual([]);

    const done = update(again.model, {
      kind: "finished",
      requestId: 1,
      outcome: synced(),
      now: 900,
    });

    expect(done.model.status).toEqual({ kind: "syncing", requestId: 2 });
    expect(done.commands).toEqual([
      { kind: "server-reached" },
      { kind: "first-sync-complete" },
      { kind: "sync", requestId: 2 },
    ]);
    expect(done.model.clockSkewMs).toBe(100);

    const settled = update(done.model, {
      kind: "finished",
      requestId: 2,
      outcome: synced({ pulled: 3 }),
      now: 950,
    });

    expect(settled.model.status).toEqual({ kind: "idle" });
    expect(settled.commands).toEqual([{ kind: "server-reached" }, { kind: "notify-tabs" }]);
  });

  it("reports a reached server even when a sync changed nothing", () => {
    // An account opened offline checks its session again on any successful sync,
    // not only when events moved.
    const first = update(syncing().model, {
      kind: "finished",
      requestId: 1,
      outcome: synced(),
      now: 900,
    });

    const quiet = update(syncing(first.model).model, {
      kind: "finished",
      requestId: 2,
      outcome: synced(),
      now: 950,
    });

    expect(quiet.commands).toEqual([{ kind: "server-reached" }]);
  });

  it("ignores late responses for an older request", () => {
    const first = syncing();

    const offline = update(first.model, {
      kind: "finished",
      requestId: 1,
      outcome: { kind: "offline" },
      now: 1,
    });

    const second = update(offline.model, { kind: "trigger", reason: "online" });
    expect(second.commands).toEqual([{ kind: "sync", requestId: 2 }]);

    const stale = update(second.model, {
      kind: "finished",
      requestId: 1,
      outcome: synced(),
      now: 2,
    });

    expect(stale.model).toBe(second.model);
    expect(
      update(init(), { kind: "finished", requestId: 1, outcome: synced(), now: 2 }).commands,
    ).toEqual([]);
  });

  it("pauses on 401 or another account's session until signed in again", () => {
    for (const [kind, reason] of [
      ["unauthorized", "expired"],
      ["wrong-account", "wrong-account"],
    ] as const) {
      const first = syncing();

      const denied = update(first.model, {
        kind: "finished",
        requestId: 1,
        outcome: { kind },
        now: 1,
      });

      expect(denied.model.status).toEqual({ kind: "signed-out" });
      expect(denied.commands).toEqual([{ kind: "expire-session", reason }]);

      for (const trigger of ["manual", "online", "interval", "append"] as const)
        expect(update(denied.model, { kind: "trigger", reason: trigger }).model).toBe(denied.model);
    }
  });

  it("backs off with growing, capped delays and retries at once on real signals", () => {
    let model: Model = { ...init(), status: { kind: "idle" } };
    const delays: number[] = [];

    for (let attempt = 0; attempt < 9; attempt++) {
      const started = update(model, { kind: "trigger", reason: "retry" });
      const id = started.commands.find((command) => command.kind === "sync");

      const failed = update(started.model, {
        kind: "finished",
        requestId: id?.kind === "sync" ? id.requestId : 0,
        outcome: { kind: "failed", message: "Server error" },
        now: 0,
      });

      const schedule = failed.commands[0];
      delays.push(schedule?.kind === "schedule-retry" ? schedule.at : -1);
      model = failed.model;
    }

    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
    expect(backoffDelay(1)).toBe(1000);
    expect(model.error).toBe("Server error");
    expect(update(model, { kind: "trigger", reason: "interval" }).model).toBe(model);
    expect(update(model, { kind: "trigger", reason: "manual" }).commands).toEqual([
      { kind: "cancel-retry" },
      { kind: "sync", requestId: 10 },
    ]);

    const offline = update(model, { kind: "went-offline" });
    expect(offline.model.status).toEqual({ kind: "offline" });
    expect(offline.commands).toEqual([{ kind: "cancel-retry" }]);
  });

  it("shows a server older than the app until a sync without unknown types", () => {
    const first = syncing();

    const behind = update(first.model, {
      kind: "finished",
      requestId: 1,
      outcome: synced({ waiting: ["unknown-type"] }),
      now: 5,
    });

    expect(behind.model.waiting).toEqual(["unknown-type"]);

    // Final rejections changed the device log, so other tabs re-read it.
    const rejected = update(syncing(behind.model).model, {
      kind: "finished",
      requestId: 2,
      outcome: synced({ rejected: [{ id: "0000000000001:0000:phone001", reason: "invalid" }] }),
      now: 6,
    });

    expect(rejected.model.waiting).toEqual([]);
    expect(rejected.commands).toContainEqual({ kind: "notify-tabs" });
    const twice = rejected;

    const outdated = update(syncing(twice.model).model, {
      kind: "finished",
      requestId: 3,
      outcome: { kind: "outdated" },
      now: 7,
    });

    expect(outdated.model.status).toEqual({ kind: "outdated-client" });
    expect(update(outdated.model, { kind: "trigger", reason: "manual" }).commands).toEqual([]);
  });

  it("backs off at least as long as a 429 asks", () => {
    const limited = update(syncing().model, {
      kind: "finished",
      requestId: 1,
      outcome: { kind: "rate-limited", retryAfterMs: 30_000 },
      now: 100,
    });

    expect(limited.model.status).toEqual({ kind: "backoff", attempt: 1, retryAt: 30_100 });
    expect(limited.commands).toEqual([{ kind: "schedule-retry", at: 30_100 }]);
    expect(limited.model.error).toBe("The server asked Vigla to sync less often.");
  });

  it("waits for the device log before syncing, even when online fires first", () => {
    const opening = init();

    // `online` and a visible page can fire while IndexedDB is still opening.
    for (const message of [
      { kind: "trigger", reason: "online" },
      { kind: "trigger", reason: "visible" },
      { kind: "went-offline" },
      { kind: "finished", requestId: 1, outcome: synced(), now: 1 },
    ] as const)
      expect(update(opening, message)).toEqual({ model: opening, commands: [] });

    const opened = update(opening, { kind: "store-opened" });
    expect(opened.model.status).toEqual({ kind: "syncing", requestId: 1 });
    expect(opened.commands).toEqual([{ kind: "sync", requestId: 1 }]);
    expect(update(opened.model, { kind: "store-opened" }).commands).toEqual([]);
  });
});
