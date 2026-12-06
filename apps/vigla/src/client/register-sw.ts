/** Register Vigla's worker in production builds only; scope is /vigla/ by its path. */
export function registerServiceWorker(onUpdate: (apply: () => void) => void) {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return () => {};

  let reloading = false;

  const reload = () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  };

  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
      worker.postMessage({ type: "skip-waiting" }, []);
    });

  void navigator.serviceWorker
    .register("/vigla/sw.js", { scope: "/vigla/" })
    .then((registration) => {
      // A waiting worker means a new version is ready; it activates only on request.
      if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;

        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller)
            offer(installing);
        });
      });
    })
    .catch(() => {
      // The app still works online without a worker.
    });

  return () => navigator.serviceWorker.removeEventListener("controllerchange", reload);
}
