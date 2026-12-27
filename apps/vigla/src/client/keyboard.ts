/** Less than this is browser chrome or a stale offset, not an on-screen keyboard. */
const minimumKeyboard = 120;

/**
 * iOS lays its keyboard over the page and may shift what is visible, while fixed
 * elements stay where they were. Publish both as `--keyboard` and `--visible-top`, so
 * sheets end above the keyboard and toasts stay in view. Returns the cleanup.
 */
export function trackKeyboard() {
  const viewport = window.visualViewport;

  if (!viewport) return;
  const { style } = document.documentElement;

  function measure() {
    // A pinch zoom shrinks the visible area too, without a keyboard.
    const covered = viewport!.scale > 1.01 ? 0 : window.innerHeight - viewport!.height;
    const open = covered >= minimumKeyboard;

    style.setProperty("--keyboard", `${open ? Math.round(covered - viewport!.offsetTop) : 0}px`);
    style.setProperty("--visible-top", `${open ? Math.round(viewport!.offsetTop) : 0}px`);
  }

  measure();
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);

  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    style.removeProperty("--keyboard");
    style.removeProperty("--visible-top");
  };
}
