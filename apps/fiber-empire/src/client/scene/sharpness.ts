const watched = 12;
const slowFrame = 50;

/**
 * Pixels are what a farm without a real graphics card costs most. Once most frames take
 * longer than 50 ms, this halves the pixel ratio. It does so only once and never goes back,
 * as every change can be seen.
 */
export function createSharpness(start: number) {
  let ratio = start;
  let frames = 0;
  let slow = 0;

  /** Takes the milliseconds since the last frame and returns the pixel ratio for the next. */
  return (milliseconds: number) => {
    frames++;

    if (milliseconds > slowFrame) slow++;

    if (frames === watched) {
      if (slow > watched * 0.75) ratio = start / 2;
      frames = slow = 0;
    }

    return ratio;
  };
}
