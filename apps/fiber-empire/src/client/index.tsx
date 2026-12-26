import { render } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { AppAppearance, AppSettings } from "@repo/shared/settings";
import { appDefinition } from "../contracts/index.ts";
import {
  achievements,
  animalStyle,
  animalStyles,
  defaultAnimalStyle,
  fiberPerClick,
  fiberPerSecond,
  formatNumber,
  stitchesPerSecond,
  type AnimalStyleId,
  type Game,
} from "../domain/index.ts";
import { FarmView } from "./farm-view.tsx";
import { execute } from "./game-commands.ts";
import { init, update, type Hint, type Message } from "./game-model.ts";
import { Shop } from "./shop.tsx";
import "@repo/shared/styles";
import "./style.css";

function Resource(props: { name: string; amount: number; rate: number }) {
  return (
    <div class="resource">
      <dt>{props.name}</dt>
      <dd>
        <strong>{formatNumber(props.amount)}</strong> <span>+{formatNumber(props.rate)}/s</span>
      </dd>
    </div>
  );
}

function Play(props: {
  game: Game;
  animalStyle: AnimalStyleId;
  gatherButton: boolean;
  dispatch: (message: Message) => void;
}) {
  // These keep their identity between purchases, so ticks do not reach the 3D farm.
  const ownedProducers = createMemo(() => props.game.producers);
  const ownedProjects = createMemo(() => props.game.projects);
  const counts = createMemo(() => ({ ...ownedProducers(), ...ownedProjects() }));
  const chosenStyle = createMemo(() => props.animalStyle);

  return (
    <>
      <FarmView
        counts={counts()}
        animalStyle={chosenStyle()}
        gatherButton={props.gatherButton}
        perClick={fiberPerClick(props.game)}
        onGather={() => props.dispatch({ kind: "gather" })}
      />
      <Shop game={props.game} dispatch={props.dispatch} />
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

  const notice = () => {
    const id = playing()?.notice?.achievement;

    return achievements.find((item) => item.id === id)?.name;
  };

  const hinted = (about: Hint["about"]) =>
    playing()?.hints.some((hint) => hint.about === about) ?? false;

  return (
    <>
      <header>
        <h1>{appDefinition.title}</h1>
        <Show when={playing()}>
          {(screen) => (
            <dl class="resources">
              <Resource
                name="Fiber"
                amount={screen().game.fiber}
                rate={fiberPerSecond(screen().game)}
              />
              <Resource
                name="Stitches"
                amount={screen().game.stitches}
                rate={stitchesPerSecond(screen().game)}
              />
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
              game={screen().game}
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
            <Show when={notice()}>{(name) => <p>★ Achievement: {name()}</p>}</Show>
            <Show when={hinted("animal-style")}>
              <p>You can change the animal style in Settings.</p>
            </Show>
            <Show when={hinted("gather-button")}>
              <p>The yarn ball gathers too. You can hide the button in Settings.</p>
            </Show>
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
