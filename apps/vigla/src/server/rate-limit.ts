/**
 * A fixed-window request limit per key, in memory. One backend instance serves
 * Vigla, so nothing is shared between processes; a restart forgets the counts.
 */
export function createRateLimit(options: { limit: number; windowMs: number; now: () => number }) {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    /** Count one request; when over the limit, how long until the next window. */
    take(key: string): { ok: true } | { ok: false; retryAfterMs: number } {
      const now = options.now();

      // Forget finished windows now and then, so idle users do not accumulate.
      if (windows.size > 1000)
        for (const [entry, window] of windows)
          if (now - window.start >= options.windowMs) windows.delete(entry);

      const current = windows.get(key);

      if (!current || now - current.start >= options.windowMs) {
        windows.set(key, { start: now, count: 1 });

        return { ok: true };
      }

      if (current.count >= options.limit)
        return { ok: false, retryAfterMs: current.start + options.windowMs - now };

      current.count++;

      return { ok: true };
    },
  };
}
