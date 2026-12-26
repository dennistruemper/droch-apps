import { createEffect, createSignal, onSettled, Show, untrack } from "solid-js";
import { animalStyles, formatNumber, type AnimalStyleId } from "../domain/index.ts";
import type { Counts, Farm } from "./scene/index.ts";

/** The 3D farm. The game stays playable through the button when it cannot start. */
export function FarmView(props: {
  counts: Counts;
  animalStyle: AnimalStyleId;
  /** Without it the yarn ball gathers, so it only disappears when there is a farm. */
  gatherButton: boolean;
  perClick: number;
  onGather: () => void;
}) {
  const [state, setState] = createSignal<
    { kind: "loading" } | { kind: "ready"; farm: Farm } | { kind: "unavailable" }
  >({ kind: "loading" });

  /** The style the animals wear now, and one that could not be loaded. */
  const [worn, setWorn] = createSignal<AnimalStyleId | null>(null);
  const [failed, setFailed] = createSignal<AnimalStyleId | null>(null);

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

        const style = untrack(() => props.animalStyle);

        const created = await createFarm(host, {
          onGather: gather,
          style,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)"),
        });

        if (disposed) {
          created.dispose();

          return;
        }

        farm = created;
        applyTheme();
        themeChanges.observe(root, { attributeFilter: ["data-theme", "style"] });
        setWorn(style);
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

  createEffect(
    () => ({ state: state(), style: props.animalStyle }),
    ({ state: current, style }) => {
      if (current.kind !== "ready") return;
      let outdated = false;
      setFailed(null);
      current.farm.setStyle(style).then(
        () => {
          if (!outdated) setWorn(style);
        },
        () => {
          if (!outdated) setFailed(style);
        },
      );

      return () => {
        outdated = true;
      };
    },
  );

  return (
    <section
      class="farm"
      aria-label="Farm"
      data-farm={state().kind}
      data-animals={worn()}
      ref={(element) => {
        host = element;
      }}
    >
      <Show when={state().kind === "unavailable"}>
        <p class="farm-message">The 3D farm needs WebGL, which this browser doesn't provide.</p>
      </Show>
      <Show when={failed()}>
        {(id) => (
          <p class="farm-message" role="alert">
            {animalStyles.find((style) => style.id === id())?.name} animals couldn't be loaded.
            Check your connection, then choose them again.
          </p>
        )}
      </Show>
      <div
        class="gains"
        aria-hidden="true"
        ref={(element) => {
          gains = element;
        }}
      />
      <button
        class={["gather", { tucked: !props.gatherButton && state().kind !== "unavailable" }]}
        type="button"
        onClick={() => gather()}
      >
        Gather fiber <span>+{formatNumber(props.perClick)}</span>
      </button>
    </section>
  );
}
