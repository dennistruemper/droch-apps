import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { formatNumber } from "../domain/index.ts";
import type { Counts, Farm } from "./scene/index.ts";

/** The 3D farm. The game stays playable through the button when it cannot start. */
export function FarmView(props: { counts: Counts; perClick: number; onGather: () => void }) {
  const [state, setState] = createSignal<
    { kind: "loading" } | { kind: "ready"; farm: Farm } | { kind: "unavailable" }
  >({ kind: "loading" });

  let host!: HTMLElement;
  let gains!: HTMLDivElement;

  function gather(at?: { x: number; y: number }) {
    const gain = document.createElement("span");
    gain.textContent = `+${formatNumber(props.perClick)}`;
    gain.style.left = `${at?.x ?? host.clientWidth / 2}px`;
    gain.style.top = `${at?.y ?? host.clientHeight / 2}px`;
    gains.append(gain);
    window.setTimeout(() => gain.remove(), 900);

    const current = state();

    if (current.kind === "ready") current.farm.bounce();
    props.onGather();
  }

  onSettled(() => {
    let farm: Farm | undefined;
    let disposed = false;
    const root = document.documentElement;

    const applyTheme = () => farm?.setNight(getComputedStyle(root).colorScheme.includes("dark"));

    const themeChanges = new MutationObserver(applyTheme);

    async function start() {
      try {
        // Three.js is the largest part of the app, so the shop appears before it.
        const { createFarm } = await import("./scene/index.ts");

        if (disposed) return;

        const created = await createFarm(host, {
          onGather: gather,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)"),
        });

        if (disposed) {
          created.dispose();

          return;
        }

        farm = created;
        applyTheme();
        themeChanges.observe(root, { attributeFilter: ["data-theme", "style"] });
        setState({ kind: "ready", farm });
      } catch {
        if (!disposed) setState({ kind: "unavailable" });
      }
    }

    void start();

    return () => {
      disposed = true;
      themeChanges.disconnect();
      farm?.dispose();
    };
  });

  createEffect(
    () => ({ state: state(), counts: props.counts }),
    ({ state: current, counts }) => {
      if (current.kind === "ready") current.farm.show(counts);
    },
  );

  return (
    <section
      class="farm"
      aria-label="Farm"
      data-farm={state().kind}
      ref={(element) => {
        host = element;
      }}
    >
      <Show when={state().kind === "unavailable"}>
        <p class="farm-message">The 3D farm needs WebGL, which this browser doesn't provide.</p>
      </Show>
      <div
        class="gains"
        aria-hidden="true"
        ref={(element) => {
          gains = element;
        }}
      />
      <button class="gather" type="button" onClick={() => gather()}>
        Gather fiber <span>+{formatNumber(props.perClick)}</span>
      </button>
    </section>
  );
}
