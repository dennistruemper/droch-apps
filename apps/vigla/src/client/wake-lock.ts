import { createEffect } from "solid-js";

/**
 * Keep the screen on while `active`, such as during a running stopwatch. The browser
 * drops the lock when the app goes to the background, so it is taken again on return.
 * Without support, or when refused (low battery), the screen turns off as usual.
 */
export function useWakeLock(active: () => boolean) {
  createEffect(active, (on) => {
    if (!on || !("wakeLock" in navigator)) return;

    let released = false;
    let lock: WakeLockSentinel | null = null;

    async function acquire() {
      if (released || document.visibilityState !== "visible" || (lock && !lock.released)) return;

      try {
        const next = await navigator.wakeLock.request("screen");

        // Stopped, or taken by another call, while the request was open.
        if (released || (lock && !lock.released)) await next.release();
        else lock = next;
      } catch {
        // Refused; timing works without it.
      }
    }

    const onVisible = () => void acquire();

    onVisible();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => undefined);
    };
  });
}
