import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import {
  animalKinds,
  benchRoom,
  byId,
  canCraft,
  canGive,
  canMix,
  chapters,
  counted,
  cropSeconds,
  currentStep,
  dyes,
  fondest,
  hasLetters,
  keepsakes,
  knownCrops,
  knownRecipes,
  letterTemplate,
  materials,
  mixed,
  offers,
  panels,
  people,
  recipes,
  reward,
  salePrice,
  stepIndex,
  stepProgress,
  story,
  tapestrySize,
  treatRoom,
  treats,
  wantedColor,
  workSpeed,
  type Bundle,
  type DyeId,
  type Farm,
  type FarmAnimal,
  type Letter,
  type RecipeId,
  type TreatId,
  type WantedColor,
} from "../domain/index.ts";
import type { FarmAction } from "./game-model.ts";

type PanelProps = { farm: Farm; dispatch: (action: FarmAction) => void };

const pictures = new Map([
  ["angora", "angora.svg"],
  ["mittens", "mittens.svg"],
  ["goat", "goat.svg"],
  ["socks", "socks.svg"],
  ["shawl", "shawl.svg"],
  ["ribbon", "ribbon.svg"],
  ["sixth-panel", "sixth-panel.svg"],
  ["madder", "madder.svg"],
  ["weld", "weld.svg"],
  ["woad", "woad.svg"],
  ["mulberry", "mulberry.svg"],
  ["watering-can", "watering-can.svg"],
  ["clover", "clover.svg"],
  ["apple", "apple.svg"],
  ["carrot", "carrot.svg"],
  ["barn", "fiber-farm.png"],
]);

const image = (id: string) => `/fiber-empire/images/${pictures.get(id) ?? `${id}.png`}`;

function Picture(props: { id: string }) {
  return <img src={image(props.id)} alt="" width="64" height="48" />;
}

/** A button that stays focusable while it has nothing to do. */
function Action(props: {
  ready: boolean;
  label?: string;
  onPress: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      class="action"
      aria-label={props.label}
      aria-disabled={props.ready ? "false" : "true"}
      onClick={() => props.onPress()}
    >
      {props.children}
    </button>
  );
}

/** Wanted pieces, each with how many are ready. */
function Goods(props: { farm: Farm; goods: Bundle }) {
  return (
    <ul class="goods">
      <For each={recipes.filter(({ id }) => props.goods[id])}>
        {({ id }) => {
          const wanted = () => props.goods[id] ?? 0;
          const ready = () => Math.min(wanted(), props.farm.goods[id]);

          return (
            <li class={{ complete: ready() >= wanted() }}>
              <Picture id={id} />
              <span>
                {counted(id, wanted())}
                <span class="have">
                  {ready()} of {wanted()} ready
                </span>
              </span>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

function LetterCard(props: PanelProps & { letter: Letter }) {
  const template = () => letterTemplate(props.letter);
  const sender = () => byId(people, template().from).name;

  return (
    <li class="letter">
      <h3>{sender()}</h3>
      <p>{template().text}</p>
      <Goods farm={props.farm} goods={template().goods} />
      <div class="actions">
        <Action
          ready={canGive(props.farm, template().goods)}
          label={`Give · ${reward(template().goods)} buttons, ${sender()}`}
          onPress={() => props.dispatch({ kind: "answer-letter", letter: props.letter.id })}
        >
          Give · {reward(template().goods)} buttons
        </Action>
        <button
          type="button"
          class="quiet"
          aria-label={`Swap the letter from ${sender()}`}
          onClick={() => props.dispatch({ kind: "pass-letter", letter: props.letter.id })}
        >
          Swap letter
        </button>
      </div>
    </li>
  );
}

const taskNames = {
  sheep: "Shear sheep",
  alpaca: "Shear alpacas",
  angora: "Brush a bunny",
  goat: "Comb goats",
} as const;

/** Two dyes make a colour, which is shown before anything is used up. */
function Pots(props: PanelProps & { color: WantedColor }) {
  const [first, setFirst] = createSignal<DyeId>("red");
  const [second, setSecond] = createSignal<DyeId>("red");
  const [answer, setAnswer] = createSignal("");
  const mixture = () => mixed(first(), second());

  const choices = [
    { name: "First pot", value: first, set: setFirst },
    { name: "Second pot", value: second, set: setSecond },
  ];

  const show = () => {
    if (mixture().id === props.color.id) {
      setAnswer("");
      props.dispatch({ kind: "mix", first: first(), second: second() });
    } else setAnswer(`“A lovely ${mixture().name.toLowerCase()},” says Linnea. “But no.”`);
  };

  return (
    <div class="pots">
      <p>{props.color.wish}</p>
      <For each={choices}>
        {({ name, value, set }) => (
          <fieldset class="choices">
            <legend>{name}</legend>
            <For each={dyes}>
              {(dye) => (
                <label>
                  <input
                    type="radio"
                    name={name}
                    checked={value() === dye.id}
                    onChange={() => {
                      set(dye.id);
                      setAnswer("");
                    }}
                  />
                  {dye.name} ({props.farm.fibers[dye.id]})
                </label>
              )}
            </For>
          </fieldset>
        )}
      </For>
      <p class="mixture">
        <span class="swatch" style={{ background: mixture().shade }} />
        {mixture().name}
      </p>
      <Action ready={canMix(props.farm, first(), second())} onPress={show}>
        Show Linnea
      </Action>
      <p role="status">{answer()}</p>
    </div>
  );
}

function StoryTask(props: PanelProps) {
  const task = () => currentStep(props.farm).task;

  const label = () => {
    const now = task();

    switch (now.kind) {
      case "tend":
        return taskNames[now.animal];
      case "help":
        return "Answer letters";
      case "befriend":
        return "Win their trust with treats";
      case "search":
        return "Look around the farm";
      case "pick":
        return now.crops.length > 1 ? "Pick the dye plants" : "Collect empty cocoons";
      case "make":
        return `Make ${byId(recipes, now.recipe).name.toLowerCase()}`;
      case "wait":
        return "Give it time";
      case "mix":
        return "Mix the colours";
      case "read":
      case "deliver":
      case "end":
        return "";
      default:
        return now satisfies never;
    }
  };

  const amount = () => {
    const progress = stepProgress(props.farm);

    if (!progress) return "";
    const { done, of } = progress;

    return task().kind === "wait" ? `${Math.ceil(of - done)} s left` : `${done} of ${of}`;
  };

  const reading = () => {
    const now = task();

    return now.kind === "read" ? now.button : null;
  };

  const delivery = () => {
    const now = task();

    return now.kind === "deliver" ? now : null;
  };

  const spots = () => {
    const now = task();

    return now.kind === "search" ? now.spots : [];
  };

  return (
    <>
      <Show when={reading()}>
        {(button) => (
          <button type="button" onClick={() => props.dispatch({ kind: "read-on" })}>
            {button()}
          </button>
        )}
      </Show>
      <Show when={delivery()}>
        {(wanted) => (
          <>
            <Goods farm={props.farm} goods={wanted().goods} />
            <Action
              ready={canGive(props.farm, wanted().goods)}
              onPress={() => props.dispatch({ kind: "deliver" })}
            >
              Give to {byId(people, wanted().to).name}
            </Action>
          </>
        )}
      </Show>
      <Show when={label()}>
        <div class="task">
          <span>{label()}</span>
          <span class="amount">{amount()}</span>
          <progress
            aria-label={label()}
            value={stepProgress(props.farm)?.done ?? 0}
            max={stepProgress(props.farm)?.of ?? 1}
          />
        </div>
      </Show>
      <Show when={wantedColor(props.farm)}>{(color) => <Pots {...props} color={color()} />}</Show>
      <Show when={spots().length}>
        <ul class="spots">
          <For each={spots()}>
            {(spot) => (
              <li>
                <Show
                  when={props.farm.found.includes(spot.id)}
                  fallback={
                    <button
                      type="button"
                      onClick={() => props.dispatch({ kind: "search", spot: spot.id })}
                    >
                      {spot.name}
                    </button>
                  }
                >
                  <strong>{spot.name}</strong>
                  <p>{spot.found}</p>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}

export function StoryPanel(props: PanelProps) {
  const step = () => currentStep(props.farm);
  const chapter = () => chapters.find(({ number }) => number === step().chapter)!;

  return (
    <>
      <article class="story">
        <h2>
          Chapter {chapter().number}: {chapter().title}
        </h2>
        <h3>{step().title}</h3>
        <p>{step().text}</p>
        <Show when={step().from}>{(from) => <p class="signed">{from()}</p>}</Show>
        <StoryTask {...props} />
      </article>
      <Show when={hasLetters(props.farm)}>
        <h2>Letters</h2>
        <ul>
          <For each={props.farm.letters} keyed={(letter) => letter.id}>
            {(letter) => (
              <LetterCard farm={props.farm} dispatch={props.dispatch} letter={letter()} />
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}

function AnimalCard(props: PanelProps & { animal: FarmAnimal; treat: TreatId }) {
  const kind = () => byId(animalKinds, props.animal.kind);

  const work = () => {
    const { strokes, verb } = kind();

    return strokes > 1 ? `${verb} ${props.animal.strokes}/${strokes}` : verb;
  };

  const taste = () => {
    const { tried, likes } = props.animal;

    if (tried.includes(likes)) return `Loves ${byId(treats, likes).name.toLowerCase()}`;

    return tried.length
      ? `Not so keen on ${tried.map((id) => byId(treats, id).name.toLowerCase()).join(" or ")}`
      : "";
  };

  return (
    <li class="row">
      <Picture id={props.animal.kind} />
      <div class="row-body">
        <h3>
          {props.animal.name}
          <span
            class="hearts"
            role="img"
            aria-label={`Fondness ${props.animal.fondness} of ${fondest}`}
          >
            {"♥".repeat(props.animal.fondness)}
            <span>{"♡".repeat(fondest - props.animal.fondness)}</span>
          </span>
        </h3>
        <Show when={props.animal.home} fallback={<p>Keeps its distance</p>}>
          <progress aria-label={`${props.animal.name}’s coat`} value={props.animal.coat} max="1" />
        </Show>
        <Show when={taste()}>
          <p>{taste()}</p>
        </Show>
        <div class="actions">
          <Show when={props.animal.home}>
            <Action
              ready={props.animal.coat === 1}
              label={`${work()}, ${props.animal.name}`}
              onPress={() => props.dispatch({ kind: "tend", animal: props.animal.id })}
            >
              {work()}
            </Action>
          </Show>
          <Action
            ready={props.farm.treats > 0}
            label={`Treat ${props.animal.name} to ${byId(treats, props.treat).name.toLowerCase()}`}
            onPress={() =>
              props.dispatch({ kind: "give-treat", animal: props.animal.id, treat: props.treat })
            }
          >
            Treat
          </Action>
        </div>
      </div>
    </li>
  );
}

export function AnimalsPanel(props: PanelProps) {
  const [treat, setTreat] = createSignal<TreatId>("clover");
  // The shy ones are what the story is waiting for.
  const animals = () => props.farm.animals.toSorted((a, b) => Number(a.home) - Number(b.home));

  return (
    <>
      <h2 class="sr-only">Animals</h2>
      <fieldset class="treat-bar">
        <legend class="sr-only">Treat to give</legend>
        <p>
          Treats <strong>{`${props.farm.treats} of ${treatRoom}`}</strong>
        </p>
        <For each={treats}>
          {({ id, name }) => (
            <label>
              <input
                type="radio"
                name="treat"
                checked={treat() === id}
                onChange={() => setTreat(id)}
              />
              <img src={image(id)} alt="" width="24" height="24" />
              {name}
            </label>
          )}
        </For>
      </fieldset>
      <ul>
        <For each={animals()} keyed={(animal) => animal.id}>
          {(animal) => (
            <AnimalCard
              farm={props.farm}
              dispatch={props.dispatch}
              animal={animal()}
              treat={treat()}
            />
          )}
        </For>
      </ul>
    </>
  );
}

const minutes = (seconds: number) =>
  [
    [Math.floor(Math.ceil(seconds) / 60), "min"],
    [Math.ceil(seconds) % 60, "s"],
  ]
    .filter(([count]) => count)
    .map((part) => part.join(" "))
    .join(" ");

export function GardenPanel(props: PanelProps) {
  return (
    <>
      <h2 class="sr-only">Garden</h2>
      <p class="stock">
        <For each={dyes}>
          {(dye) => (
            <span>
              {dye.name} <strong>{props.farm.fibers[dye.id]}</strong>
            </span>
          )}
        </For>
      </p>
      <ul>
        <For each={knownCrops(props.farm)}>
          {({ id, name, gives, amount }) => (
            <li class="row">
              <Picture id={id} />
              <div class="row-body">
                <h3>
                  {name}{" "}
                  <span class="amount">
                    {amount} {gives}
                  </span>
                </h3>
                <progress aria-label={`${name}, grown`} value={props.farm.garden[id]} max="1" />
                <div class="actions">
                  <Action
                    ready={props.farm.garden[id] === 1}
                    label={`Pick, ${name.toLowerCase()}`}
                    onPress={() => props.dispatch({ kind: "pick", crop: id })}
                  >
                    Pick
                  </Action>
                  <Show when={props.farm.garden[id] < 1}>
                    <span class="amount wait">
                      {minutes((1 - props.farm.garden[id]) * cropSeconds(props.farm, id))}
                    </span>
                  </Show>
                </div>
              </div>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}

export function CraftPanel(props: PanelProps) {
  const speed = () => workSpeed(props.farm);

  const needs = (id: RecipeId) => {
    const wanted: Partial<Record<string, number>> = byId(recipes, id).needs;

    return materials
      .filter((material) => wanted[material.id])
      .map((material) => `${wanted[material.id]} ${material.name.toLowerCase()}`)
      .join(", ");
  };

  return (
    <Show
      when={knownRecipes(props.farm).length}
      fallback={<p>Nana’s needles are waiting. You need some wool first.</p>}
    >
      <section class="bench" aria-label="Workbench">
        <h2>
          Workbench{" "}
          <span class="amount">
            {props.farm.bench.length} of {benchRoom(props.farm)}
          </span>
        </h2>
        <Show when={props.farm.bench[0]}>
          {(work) => (
            <div class="task">
              <span>{byId(recipes, work().recipe).name}</span>
              <span class="amount">{minutes(work().left / speed())}</span>
              <progress
                aria-label={byId(recipes, work().recipe).name}
                value={byId(recipes, work().recipe).work - work().left}
                max={byId(recipes, work().recipe).work}
              />
            </div>
          )}
        </Show>
        <Show when={props.farm.bench.length > 1}>
          <p>
            Next:{" "}
            {props.farm.bench
              .slice(1)
              .map(({ recipe }) => byId(recipes, recipe).name.toLowerCase())
              .join(", ")}
          </p>
        </Show>
      </section>
      <ul>
        <For each={knownRecipes(props.farm)}>
          {({ id, name, work }) => (
            <li class="row">
              <Picture id={id} />
              <div class="row-body">
                <h3>
                  {name} <span class="amount">{props.farm.goods[id]} ready</span>
                </h3>
                <p>
                  {needs(id)} · {minutes(work / speed())}
                </p>
                <div class="actions">
                  <Action
                    ready={canCraft(props.farm, id)}
                    label={`Craft ${name.toLowerCase()}`}
                    onPress={() => props.dispatch({ kind: "craft", recipe: id })}
                  >
                    Craft
                  </Action>
                  <Show when={props.farm.helpers["yarn-shop"] && salePrice(props.farm, id)}>
                    <Action
                      ready={props.farm.goods[id] > 0}
                      label={`Sell · ${salePrice(props.farm, id)} buttons, ${name.toLowerCase()}`}
                      onPress={() => props.dispatch({ kind: "sell", recipe: id })}
                    >
                      Sell · {salePrice(props.farm, id)}
                    </Action>
                  </Show>
                </div>
              </div>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function MarketPanel(props: PanelProps) {
  return (
    <Show
      when={offers(props.farm).length}
      fallback={<p>The market opens once the neighbours know you.</p>}
    >
      <h2 class="sr-only">Market</h2>
      <ul>
        <For each={offers(props.farm)} keyed={(offer) => offer.id}>
          {(offer) => (
            <li class="row">
              <Picture id={offer().id} />
              <div class="row-body">
                <h3>
                  {offer().name}{" "}
                  <span class="amount">
                    {offer().owned} of {offer().room}
                  </span>
                </h3>
                <p>{offer().effect}</p>
                <Show when={offer().owned < offer().room}>
                  <div class="actions">
                    <Action
                      ready={props.farm.buttons >= offer().price}
                      label={`Buy · ${offer().price} buttons, ${offer().name.toLowerCase()}`}
                      onPress={() => props.dispatch({ kind: "buy", offer: offer().id })}
                    >
                      Buy · {offer().price} buttons
                    </Action>
                  </div>
                </Show>
              </div>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function BookPanel(props: PanelProps) {
  const past = () => story.slice(0, stepIndex(props.farm.step));
  const friends = () => people.filter(({ id }) => props.farm.helped[id]);
  const made = () => recipes.filter(({ id }) => props.farm.made[id]);

  return (
    <div class="book">
      <h2>
        Nana’s tapestry{" "}
        <span class="amount">
          {panels(props.farm).length} of {tapestrySize}
        </span>
      </h2>
      <ol class="tapestry">
        <For each={Array.from({ length: tapestrySize }, (_, index) => index)}>
          {(index) => (
            <li class={{ home: index < panels(props.farm).length }}>
              {panels(props.farm)[index] ?? <span class="sr-only">Still missing</span>}
            </li>
          )}
        </For>
      </ol>
      <Show when={friends().length}>
        <h2>Friends</h2>
        <ul class="entries">
          <For each={friends()}>
            {({ id, name, role }) => (
              <li>
                <strong>{name}</strong>
                <span>{role}</span>
                <span class="amount">Helped {props.farm.helped[id]}×</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={made().length}>
        <h2>Made by hand</h2>
        <ul class="entries">
          <For each={made()}>
            {({ id, name }) => (
              <li>
                <strong>{name}</strong>
                <span class="amount">{props.farm.made[id]}×</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={past().length}>
        <details>
          <summary>The story so far</summary>
          <For each={past()}>
            {({ title, text }) => (
              <>
                <h3>{title}</h3>
                <p>{text}</p>
              </>
            )}
          </For>
        </details>
      </Show>
      <Show when={props.farm.keepsakes.length}>
        <details>
          <summary>From the old days ({props.farm.keepsakes.length})</summary>
          <p>
            {keepsakes
              .filter(({ id }) => props.farm.keepsakes.includes(id))
              .map(({ name }) => `★ ${name}`)
              .join(", ")}
          </p>
        </details>
      </Show>
    </div>
  );
}
