import { render } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { AppAppearance, AppSettings } from "@repo/shared/settings";
import { appDefinition } from "../contracts/index.ts";
import {
  animalStyle,
  amount,
  animalStyles,
  crops,
  currentStep,
  defaultAnimalStyle,
  knownCrops,
  knownFibers,
  language,
  languages,
  panels,
  type AnimalStyleId,
  type Farm,
  type Localized,
} from "../domain/index.ts";
import { FarmView } from "./farm-view.tsx";
import { handGain, pickGain, tapGain } from "./feedback.ts";
import { execute, readLanguage } from "./game-commands.ts";
import { init, update, type FarmAction, type Message } from "./game-model.ts";
import { LanguageContext, useText } from "./language.ts";
import {
  AnimalsPanel,
  BookPanel,
  CraftPanel,
  GardenPanel,
  MarketPanel,
  StoryPanel,
} from "./panels.tsx";
import type { FarmScene } from "./scene/index.ts";
import { sectionNames, texts } from "./texts.ts";
import "@repo/shared/styles";
import "./style.css";

function Resource(props: { name: Localized; amount: number }) {
  const t = useText();

  return (
    <div class="resource">
      <dt>{t(props.name)}</dt>
      <dd>{t(amount(props.amount))}</dd>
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
  const t = useText();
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

  const handLabel = createMemo(() => t(props.farm.bench.length ? texts.lendHand : texts.gather));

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

          return t(gain);
        }}
        onAnimal={(id) => {
          const gain = tapGain(props.farm, id);
          props.dispatch({ kind: "tend", animal: id });

          return t(gain);
        }}
        onCrop={(name) => {
          const crop = crops.find(({ id }) => id === name);

          if (!crop) return "";
          const gain = pickGain(props.farm, crop.id);
          props.dispatch({ kind: "pick", crop: crop.id });

          return t(gain);
        }}
        onSpot={(spot) => props.dispatch({ kind: "search", spot })}
      />
      <div class={["shop", { folded: !open() }]}>
        <nav class="sections" aria-label={t(texts.farmBook)}>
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
                {t(sectionNames[name])}
                <Show when={waiting(name)}>
                  <span class="ready">
                    {waiting(name)}
                    <span class="sr-only"> {t(texts.waiting)}</span>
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
          aria-label={t(sectionNames[section()])}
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
            aria-label={t(texts.wholeFarm)}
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
  const initial = init(readLanguage());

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

  const currentLanguage = createMemo(() => model().language);
  const t = (text: Localized) => text[currentLanguage()];

  createEffect(currentLanguage, (used) => {
    document.documentElement.lang = used;
  });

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
    <LanguageContext value={currentLanguage}>
      <header>
        <h1>{appDefinition.title}</h1>
        <Show when={playing()}>
          {(screen) => (
            <dl class="resources">
              <Resource name={texts.buttons} amount={screen().farm.buttons} />
              <For each={knownFibers(screen().farm)}>
                {({ id, name }) => <Resource name={name} amount={screen().farm.fibers[id]} />}
              </For>
            </dl>
          )}
        </Show>
        <nav aria-label={t(texts.navigation)}>
          <a href="/">{t(texts.allApps)}</a>
          <AppSettings appId={appDefinition.id} language={currentLanguage()}>
            <section>
              <label for="language">{t(texts.language)}</label>
              <select
                id="language"
                value={currentLanguage()}
                onChange={(event) => {
                  const chosen = language(event.currentTarget.value);

                  if (chosen) dispatch({ kind: "choose-language", language: chosen });
                }}
              >
                <For each={languages}>
                  {({ id, name }) => (
                    <option value={id} lang={id}>
                      {name}
                    </option>
                  )}
                </For>
              </select>
            </section>
            <Show when={playing()}>
              {(screen) => (
                <section>
                  <label for="animal-style">{t(texts.animalStyle)}</label>
                  <select
                    id="animal-style"
                    value={screen().chosenStyle ?? defaultAnimalStyle}
                    onChange={(event) => {
                      const style = animalStyle(event.currentTarget.value);

                      if (style) dispatch({ kind: "choose-style", style });
                    }}
                  >
                    <For each={animalStyles}>
                      {(style) => <option value={style.id}>{t(style.name)}</option>}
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
                    {t(texts.showGatherButton)}
                  </label>
                </section>
              )}
            </Show>
            <button type="button" onClick={() => dispatch({ kind: "reset" })}>
              {t(texts.resetGame)}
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
          <Show when={model().warning}>{(warning) => <p role="alert">{t(warning())}</p>}</Show>
          <div role="status">
            <For each={playing()?.notices ?? []}>{({ text }) => <p>{t(text)}</p>}</For>
          </div>
        </div>
      </main>
    </LanguageContext>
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
