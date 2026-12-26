const suffixes = [
  [1e15, "Qa"],
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
] as const;

function round(value: number, digits: number) {
  const factor = 10 ** digits;

  return String(Math.round(value * factor) / factor);
}

/** Short game numbers: 18.2, 143, 1.5K, 75K, 2.35M. */
export function formatNumber(value: number): string {
  for (const [divisor, suffix] of suffixes) {
    if (value >= divisor) {
      const scaled = value / divisor;

      return round(scaled, scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2) + suffix;
    }
  }

  return round(value, value >= 100 ? 0 : 1);
}
