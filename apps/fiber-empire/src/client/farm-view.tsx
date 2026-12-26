import { createEffect, createSignal, onSettled, Show, untrack } from "solid-js";
import { animalStyles, type AnimalStyleId } from "../domain/index.ts";
import type { Farm, FarmScene } from "./scene/index.ts";

/** The 3D farm. The game stays playable through the button when it cannot start. */
export function FarmView(props: {
  scene: FarmScene;
  animalStyle: AnimalStyleId;
  /** Without it the yarn ball gathers, so it only disappears when there is a farm. */
  gatherButton: boolean;
  /** What the yarn ball does at the moment. */
  label: string;
  /** These do something and return a few words that float up from there. */
  onGather: () => string;
  onAnimal: (id: number) => string;
  onCrop: (id: string) => string;
  onSpot: (id: string) => void;
}) {
  const [state, setState] = createSignal<
    { kind: "loading" } | { kind: "ready"; farm: Farm } | { kind: "unavailable" }
  >({ kind: "loading" });

  /** The style the animals wear now, and one that could not be loaded. */
  const [worn, setWorn] = createSignal<AnimalStyleId | null>(null);
  const [failed, setFailed] = createSignal<AnimalStyleId | null>(null);

  let host!: HTMLElement;
  let gains!: HTMLDivElement;

  function float(text: string, at?: { x: number; y: number }) {
    const gain = document.createElement("span");
    gain.textContent = text;
    gain.style.left = `${at?.x ?? host.clientWidth / 2}px`;
    gain.style.top = `${at?.y ?? host.clientHeight / 2}px`;
    gains.append(gain);
    window.setTimeout(() => gain.remove(), 900);
  }

  function gather(at?: { x: number; y: number }) {
    const current = state();

    if (current.kind === "ready") current.farm.bounce();
    float(props.onGather(), at);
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
          onAnimal: (id, at) => float(props.onAnimal(id), at),
          onCrop: (id, at) => float(props.onCrop(id), at),
          onSpot: (id) => props.onSpot(id),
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
    () => ({ state: state(), scene: props.scene }),
    ({ state: current, scene }) => {
      if (current.kind === "ready") current.farm.show(scene);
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
        <p class="farm-message">The 3D farm needs WebGL, which this browser doesn’t provide.</p>
      </Show>
      <Show when={failed()}>
        {(id) => (
          <p class="farm-message" role="alert">
            {animalStyles.find((style) => style.id === id())?.name} animals couldn’t be loaded.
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
        {props.label}
      </button>
    </section>
  );
}
