import { describe, expect, it } from "vitest";
import { createUpdateOffer, takeoverTimeoutMs } from "./register-sw.ts";

type Worker = { state: ServiceWorkerState; postMessage: (message: unknown) => void };

/** A fake service-worker container, a worker that waits and a manual timer. */
function setup(state: ServiceWorkerState = "installed") {
  const listeners = new Set<() => void>();
  const messages: unknown[] = [];
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  let reloads = 0;
  const worker: Worker = { state, postMessage: (message) => messages.push(message) };

  const container: {
    controller: Worker | null;
    addEventListener: (type: "controllerchange", listener: () => void) => void;
    removeEventListener: (type: "controllerchange", listener: () => void) => void;
  } = {
    controller: null,
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
  };

  const offer = createUpdateOffer(container, {
    reload: () => reloads++,
    setTimer: (run, ms) => timers.push({ run, ms, cleared: false }) - 1,
    clearTimer: (index) => {
      timers[index]!.cleared = true;
    },
  });

  return {
    offer,
    worker,
    container,
    messages,
    timers,
    listeners,
    reloads: () => reloads,
    /** Another tab (or this one) made the new worker control the page. */
    takeOver: () => {
      worker.state = "activated";
      container.controller = worker;

      for (const listener of listeners) listener();
    },
  };
}

describe("service worker update offer", () => {
  it("asks the waiting worker to take over and reloads on controllerchange", () => {
    const page = setup();
    page.offer.apply(page.worker);

    expect(page.messages).toEqual([{ type: "skip-waiting" }]);
    expect(page.reloads()).toBe(0);
    page.takeOver();
    expect(page.reloads()).toBe(1);
    expect(page.timers[0]).toMatchObject({ ms: takeoverTimeoutMs, cleared: true });

    // A second tap or a late timer does not reload twice.
    page.offer.apply(page.worker);
    page.timers[0]!.run();
    expect(page.reloads()).toBe(1);
  });

  it("reloads at once when another tab already activated the offered worker", () => {
    const page = setup();
    page.takeOver();
    expect(page.reloads()).toBe(0);

    page.offer.apply(page.worker);
    expect(page.reloads()).toBe(1);
    expect(page.messages).toEqual([]);
  });

  it("reloads at once for an active worker even before its controllerchange arrives", () => {
    const page = setup("activated");
    page.offer.apply(page.worker);
    expect(page.reloads()).toBe(1);
  });

  it("falls back to a plain reload when the takeover never arrives", () => {
    const page = setup();
    page.offer.apply(page.worker);
    page.timers[0]!.run();
    expect(page.reloads()).toBe(1);
  });

  it("stops listening when disposed", () => {
    const page = setup();
    page.offer.apply(page.worker);
    page.offer.dispose();
    expect(page.listeners.size).toBe(0);
    expect(page.timers[0]!.cleared).toBe(true);
  });
});
