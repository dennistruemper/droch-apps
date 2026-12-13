/** How long Reload waits for the new worker to take over before reloading anyway. */
export const takeoverTimeoutMs = 3000;

type Worker = Pick<ServiceWorker, "state" | "postMessage">;

type Container = {
  readonly controller: Worker | null;
  addEventListener(type: "controllerchange", listener: () => void): void;
  removeEventListener(type: "controllerchange", listener: () => void): void;
};

/**
 * The "new version" offer. `controllerchange` is tracked for the whole life of the
 * registration, so a worker another tab already activated is noticed: Reload then
 * reloads at once. Otherwise it asks the waiting worker to take over and reloads on
 * `controllerchange`, or after `takeoverTimeoutMs` if that never comes.
 */
export function createUpdateOffer<Timer>(
  container: Container,
  effects: {
    reload: () => void;
    setTimer: (run: () => void, ms: number) => Timer;
    clearTimer: (timer: Timer) => void;
  },
) {
  let reloading = false;
  let waiting = false;
  let controllerChanged = false;
  let timer: Timer | null = null;

  const reload = () => {
    if (reloading) return;
    reloading = true;

    if (timer !== null) effects.clearTimer(timer);
    effects.reload();
  };

  const onControllerChange = () => {
    controllerChanged = true;

    if (waiting) reload();
  };

  container.addEventListener("controllerchange", onControllerChange);

  return {
    /** What Reload does for `worker`, the version that was offered. */
    apply(worker: Worker) {
      if (reloading || waiting) return;

      // Another tab let it take over already: this page is controlled by it, or will be.
      if (container.controller === worker || worker.state === "activated" || controllerChanged) {
        reload();

        return;
      }

      waiting = true;
      worker.postMessage({ type: "skip-waiting" }, []);
      timer = effects.setTimer(reload, takeoverTimeoutMs);
    },
    dispose() {
      container.removeEventListener("controllerchange", onControllerChange);

      if (timer !== null) effects.clearTimer(timer);
    },
  };
}

/** Register Vigla's worker in production builds only; scope is /vigla/ by its path. */
export function registerServiceWorker(onUpdate: (apply: () => void) => void) {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return () => {};

  const container = navigator.serviceWorker;

  const updates = createUpdateOffer(container, {
    reload: () => location.reload(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer),
  });

  const offer = (worker: ServiceWorker) => onUpdate(() => updates.apply(worker));

  void container
    .register("/vigla/sw.js", { scope: "/vigla/" })
    .then((registration) => {
      // A waiting worker means a new version is ready; it activates only on request.
      if (registration.waiting && container.controller) offer(registration.waiting);

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;

        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && container.controller) offer(installing);
        });
      });
    })
    .catch(() => {
      // The app still works online without a worker.
    });

  return () => updates.dispose();
}
