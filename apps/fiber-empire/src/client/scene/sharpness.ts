const watched = 12;
const slowFrame = 50;

/**
 * Pixels are what a farm without a real graphics card costs most. While most frames take
 * longer than 50 ms, this halves the pixel ratio, down to half a pixel per CSS pixel. It
 * never goes back up, as the picture would keep changing.
 */
export function createSharpness(start: number, lowest = 0.5) {
  let ratio = start;
  let frames = 0;
  let slow = 0;

  /** Takes the milliseconds since the last frame and returns the pixel ratio for the next. */
  return (milliseconds: number) => {
    frames++;

    if (milliseconds > slowFrame) slow++;

    if (frames === watched) {
      if (slow > watched * 0.75) ratio = Math.min(ratio, Math.max(lowest, ratio / 2));
      frames = slow = 0;
    }

    return ratio;
  };
}
