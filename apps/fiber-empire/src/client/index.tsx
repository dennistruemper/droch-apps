import { render } from "@solidjs/web";
import { createMemo, createSignal, onSettled, Show } from "solid-js";
import { AppAppearance, AppSettings } from "@repo/shared/settings";
import { appDefinition } from "../contracts/index.ts";
import {
  achievements,
  fiberPerClick,
  fiberPerSecond,
  formatNumber,
  stitchesPerSecond,
  type Game,
} from "../domain/index.ts";
import { FarmView } from "./farm-view.tsx";
import { execute } from "./game-commands.ts";
import { init, update, type Message } from "./game-model.ts";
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

function Play(props: { game: Game; dispatch: (message: Message) => void }) {
  // These keep their identity between purchases, so ticks do not reach the 3D farm.
  const ownedProducers = createMemo(() => props.game.producers);
  const ownedProjects = createMemo(() => props.game.projects);
  const counts = createMemo(() => ({ ...ownedProducers(), ...ownedProjects() }));

  return (
    <>
      <FarmView
        counts={counts()}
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
            <button type="button" onClick={() => dispatch({ kind: "reset" })}>
              Reset game
            </button>
          </AppSettings>
        </nav>
      </header>
      <main>
        <Show when={playing()}>
          {(screen) => <Play game={screen().game} dispatch={dispatch} />}
        </Show>
        <div class="messages">
          <Show when={model().warning}>
            <p role="alert">{model().warning}</p>
          </Show>
          <div role="status">
            <Show when={notice()}>{(name) => <p>★ Achievement: {name()}</p>}</Show>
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
