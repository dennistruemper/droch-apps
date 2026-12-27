import { render } from "@solidjs/web";
import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { AppAppearance, AppSettings } from "@repo/shared/settings";
import { appDefinition } from "../contracts/index.ts";
import {
  animalStyle,
  animalStyles,
  crops,
  currentStep,
  defaultAnimalStyle,
  knownCrops,
  knownFibers,
  panels,
  type AnimalStyleId,
  type Farm,
} from "../domain/index.ts";
import { FarmView } from "./farm-view.tsx";
import { handGain, pickGain, tapGain } from "./feedback.ts";
import { execute } from "./game-commands.ts";
import { init, update, type FarmAction, type Message } from "./game-model.ts";
import {
  AnimalsPanel,
  BookPanel,
  CraftPanel,
  GardenPanel,
  MarketPanel,
  StoryPanel,
} from "./panels.tsx";
import type { FarmScene } from "./scene/index.ts";
import "@repo/shared/styles";
import "./style.css";

function Resource(props: { name: string; amount: number }) {
  return (
    <div class="resource">
      <dt>{props.name}</dt>
      <dd>{props.amount}</dd>
    </div>
  );
}

/** What the 3D farm shows. Coats are rounded, so growing ones rarely reach the scene. */
function sceneOf(farm: Farm): FarmScene {
  const { task } = currentStep(farm);

  return {
    animals: farm.animals.map(({ id, kind, character, home, coat }) => ({
      id,
      kind,
      character,
      coat: Math.floor(coat * 10) / 10,
      ready: home && coat === 1,
    })),
    counts: {
      "spinning-wheel": farm.helpers["spinning-wheel"],
      "yarn-shop": farm.helpers["yarn-shop"],
      "fiber-farm": farm.helpers.barn,
      "granny-square": farm.goods["granny-square"],
      scarf: farm.goods.scarf,
      beanie: farm.goods.beanie,
      sweater: farm.goods.sweater,
      blanket: farm.goods.blanket,
      tapestry: panels(farm).length,
      socks: farm.goods.socks,
      shawl: farm.goods.shawl,
    },
    garden: knownCrops(farm).map(({ id }) => ({
      id,
      grown: Math.floor(farm.garden[id] * 10) / 10,
    })),
    spots:
      task.kind === "search"
        ? task.spots.map(({ id }) => id).filter((id) => !farm.found.includes(id))
        : [],
  };
}

const sections = ["Story", "Animals", "Garden", "Craft", "Market", "Book"] as const;

type Section = (typeof sections)[number];

/** Upright phones, where the panel covers part of the farm. The same query is in style.css. */
const uprightPhone = "(max-width: 30rem) and (orientation: portrait)";

function Play(props: {
  farm: Farm;
  animalStyle: AnimalStyleId;
  gatherButton: boolean;
  dispatch: (action: FarmAction) => void;
}) {
  let list: HTMLElement | undefined;
  const [section, setSection] = createSignal<Section>("Story");
  const phone = window.matchMedia(uprightPhone);
  const [foldable, setFoldable] = createSignal(phone.matches);
  const [folded, setFolded] = createSignal(false);
  /** A phone that turns or unfolds has room for both, so the panel is back at once. */
  const open = () => !(foldable() && folded());
  const chosenStyle = createMemo(() => props.animalStyle);

  onSettled(() => {
    const changed = () => setFoldable(phone.matches);
    phone.addEventListener("change", changed);

    return () => phone.removeEventListener("change", changed);
  });

  // Ticks change the farm ten times a second, but rarely what the scene shows of it.
  const scene = createMemo(() => sceneOf(props.farm), {
    equals: (before, after) => JSON.stringify(before) === JSON.stringify(after),
  });

  const ready = createMemo(() => ({
    Animals: props.farm.animals.filter(({ home, coat }) => home && coat === 1).length,
    Garden: knownCrops(props.farm).filter(({ id }) => props.farm.garden[id] === 1).length,
  }));

  const waiting = (name: Section) => (name === "Animals" || name === "Garden" ? ready()[name] : 0);

  const known = createMemo(() =>
    sections.filter((name) => name !== "Garden" || knownCrops(props.farm).length),
  );

  const handLabel = createMemo(() =>
    props.farm.bench.length ? "Lend a hand" : "Gather loose wool",
  );

  return (
    <>
      <FarmView
        scene={scene()}
        animalStyle={chosenStyle()}
        gatherButton={props.gatherButton}
        label={handLabel()}
        onGather={() => {
          const gain = handGain(props.farm);
          props.dispatch({ kind: "lend-hand" });

          return gain;
        }}
        onAnimal={(id) => {
          const gain = tapGain(props.farm, id);
          props.dispatch({ kind: "tend", animal: id });

          return gain;
        }}
        onCrop={(name) => {
          const crop = crops.find(({ id }) => id === name);

          if (!crop) return "";
          const gain = pickGain(props.farm, crop.id);
          props.dispatch({ kind: "pick", crop: crop.id });

          return gain;
        }}
        onSpot={(spot) => props.dispatch({ kind: "search", spot })}
      />
      <div class={["shop", { folded: !open() }]}>
        <nav class="sections" aria-label="Farm book">
          <For each={known()}>
            {(name) => (
              <button
                type="button"
                aria-pressed={open() && section() === name ? "true" : "false"}
                onClick={() => {
                  setFolded(false);
                  setSection(name);
                  list?.scrollTo(0, 0);
                }}
              >
                {name}
                <Show when={waiting(name)}>
                  <span class="ready">
                    {waiting(name)}
                    <span class="sr-only"> ready</span>
                  </span>
                </Show>
              </button>
            )}
          </For>
        </nav>
        {/* Focusable, so the list can be scrolled with the keyboard. */}
        <section
          ref={(element) => {
            list = element;
          }}
          class="shop-list"
          aria-label={section()}
          tabindex="0"
          hidden={!open()}
        >
          <Switch>
            <Match when={section() === "Story"}>
              <StoryPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
            <Match when={section() === "Animals"}>
              <AnimalsPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
            <Match when={section() === "Garden"}>
              <GardenPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
            <Match when={section() === "Craft"}>
              <CraftPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
            <Match when={section() === "Market"}>
              <MarketPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
            <Match when={section() === "Book"}>
              <BookPanel farm={props.farm} dispatch={props.dispatch} />
            </Match>
          </Switch>
        </section>
        <Show when={foldable()}>
          <button
            type="button"
            class="fold"
            aria-label="Whole farm"
            aria-pressed={open() ? "false" : "true"}
            onClick={() => setFolded(open())}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={open() ? "M5 9l7 7 7-7" : "M5 15l7-7 7 7"} />
            </svg>
          </button>
        </Show>
      </div>
    </>
  );
}

function App() {
  const initial = init();

  let current = initial.model,
    disposed = false;

  const [model, setModel] = createSignal(current);

  function dispatch(message: Message) {
    if (disposed) return;
    const transition = update(current, message);
    current = transition.model;
    setModel(current);

    for (const command of transition.commands) {
      const response = execute(command);

      if (response) dispatch(response);
    }
  }

  onSettled(() => {
    for (const command of initial.commands) {
      const response = execute(command);

      if (response) dispatch(response);
    }

    const hidden = () => {
      if (document.visibilityState === "hidden") dispatch({ kind: "page-hidden" });
    };

    const timer = window.setInterval(() => dispatch({ kind: "tick", now: Date.now() }), 100);
    document.addEventListener("visibilitychange", hidden);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
    };
  });

  const playing = () => {
    const { screen } = model();

    return screen.kind === "playing" ? screen : null;
  };

  return (
    <>
      <header>
        <h1>{appDefinition.title}</h1>
        <Show when={playing()}>
          {(screen) => (
            <dl class="resources">
              <Resource name="Buttons" amount={screen().farm.buttons} />
              <For each={knownFibers(screen().farm)}>
                {({ id, name }) => <Resource name={name} amount={screen().farm.fibers[id]} />}
              </For>
            </dl>
          )}
        </Show>
        <nav aria-label="App navigation">
          <a href="/">All apps</a>
          <AppSettings appId={appDefinition.id}>
            <Show when={playing()}>
              {(screen) => (
                <section>
                  <label for="animal-style">Animal style</label>
                  <select
                    id="animal-style"
                    value={screen().chosenStyle ?? defaultAnimalStyle}
                    onChange={(event) => {
                      const style = animalStyle(event.currentTarget.value);

                      if (style) dispatch({ kind: "choose-style", style });
                    }}
                  >
                    <For each={animalStyles}>
                      {(style) => <option value={style.id}>{style.name}</option>}
                    </For>
                  </select>
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={screen().gatherButton ?? true}
                      onChange={(event) =>
                        dispatch({ kind: "show-button", shown: event.currentTarget.checked })
                      }
                    />
                    Show gather button
                  </label>
                </section>
              )}
            </Show>
            <button type="button" onClick={() => dispatch({ kind: "reset" })}>
              Reset game
            </button>
          </AppSettings>
        </nav>
      </header>
      <main>
        <Show when={playing()}>
          {(screen) => (
            <Play
              farm={screen().farm}
              animalStyle={screen().chosenStyle ?? defaultAnimalStyle}
              gatherButton={screen().gatherButton ?? true}
              dispatch={dispatch}
            />
          )}
        </Show>
        <div class="messages">
          <Show when={model().warning}>
            <p role="alert">{model().warning}</p>
          </Show>
          <div role="status">
            <For each={playing()?.notices ?? []}>{({ text }) => <p>{text}</p>}</For>
          </div>
        </div>
      </main>
    </>
  );
}

const element = document.getElementById("app");

if (!element) throw new Error("Missing app mount element");

render(
  () => (
    <AppAppearance appId={appDefinition.id} defaults={appDefinition.themes}>
      <App />
    </AppAppearance>
  ),
  element,
);
