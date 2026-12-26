import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import {
  amount as formatted,
  animalKinds,
  animalName,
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
  inline,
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
  same,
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
  type Localized,
  type RecipeId,
  type TreatId,
  type WantedColor,
} from "../domain/index.ts";
import type { FarmAction } from "./game-model.ts";
import { useText } from "./language.ts";
import { joined, sectionNames, taskNames, texts } from "./texts.ts";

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
  const t = useText();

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
                {t(counted(id, wanted()))}
                <span class="have">{t(texts.readyOf(ready(), wanted()))}</span>
              </span>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

function LetterCard(props: PanelProps & { letter: Letter }) {
  const t = useText();
  const template = () => letterTemplate(props.letter);
  const sender = () => byId(people, template().from).name;

  return (
    <li class="letter">
      <h3>{t(sender())}</h3>
      <p>{t(template().text)}</p>
      <Goods farm={props.farm} goods={template().goods} />
      <div class="actions">
        <Action
          ready={canGive(props.farm, template().goods)}
          label={t(joined(", ", texts.give(reward(template().goods)), sender()))}
          onPress={() => props.dispatch({ kind: "answer-letter", letter: props.letter.id })}
        >
          {t(texts.give(reward(template().goods)))}
        </Action>
        <button
          type="button"
          class="quiet"
          aria-label={t(texts.swapLetterFrom(sender()))}
          onClick={() => props.dispatch({ kind: "pass-letter", letter: props.letter.id })}
        >
          {t(texts.swapLetter)}
        </button>
      </div>
    </li>
  );
}

/** Two dyes make a colour, which is shown before anything is used up. */
function Pots(props: PanelProps & { color: WantedColor }) {
  const t = useText();
  const [first, setFirst] = createSignal<DyeId>("red");
  const [second, setSecond] = createSignal<DyeId>("red");
  const [answer, setAnswer] = createSignal<Localized | null>(null);
  const mixture = () => mixed(first(), second());

  const choices = [
    { id: "first-pot", name: texts.firstPot, value: first, set: setFirst },
    { id: "second-pot", name: texts.secondPot, value: second, set: setSecond },
  ];

  const show = () => {
    if (mixture().id === props.color.id) {
      setAnswer(null);
      props.dispatch({ kind: "mix", first: first(), second: second() });
    } else setAnswer(texts.wrongColour(mixture().name));
  };

  return (
    <div class="pots">
      <p>{t(props.color.wish)}</p>
      <For each={choices}>
        {({ id, name, value, set }) => (
          <fieldset class="choices">
            <legend>{t(name)}</legend>
            <For each={dyes}>
              {(dye) => (
                <label>
                  <input
                    type="radio"
                    name={id}
                    checked={value() === dye.id}
                    onChange={() => {
                      set(dye.id);
                      setAnswer(null);
                    }}
                  />
                  {t(dye.name)} ({t(formatted(props.farm.fibers[dye.id]))})
                </label>
              )}
            </For>
          </fieldset>
        )}
      </For>
      <p class="mixture">
        <span class="swatch" style={{ background: mixture().shade }} />
        {t(mixture().name)}
      </p>
      <Action ready={canMix(props.farm, first(), second())} onPress={show}>
        {t(texts.showLinnea)}
      </Action>
      <p role="status">{t(answer() ?? same(""))}</p>
    </div>
  );
}

function StoryTask(props: PanelProps) {
  const t = useText();
  const task = () => currentStep(props.farm).task;

  const label = (): Localized | null => {
    const now = task();

    switch (now.kind) {
      case "tend":
        return taskNames[now.animal];
      case "help":
        return texts.answerLetters;
      case "befriend":
        return texts.winTrust;
      case "search":
        return texts.lookAround;
      case "pick":
        return now.crops.length > 1 ? texts.pickDyes : texts.collectCocoons;
      case "make":
        return texts.make(byId(recipes, now.recipe).name);
      case "wait":
        return texts.giveTime;
      case "mix":
        return texts.mixColours;
      case "read":
      case "deliver":
      case "end":
        return null;
      default:
        return now satisfies never;
    }
  };

  const amount = () => {
    const progress = stepProgress(props.farm);

    if (!progress) return same("");
    const { done, of } = progress;

    return task().kind === "wait" ? texts.secondsLeft(Math.ceil(of - done)) : texts.outOf(done, of);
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
            {t(button())}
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
              {t(texts.giveTo(byId(people, wanted().to).name))}
            </Action>
          </>
        )}
      </Show>
      <Show when={label()}>
        {(name) => (
          <div class="task">
            <span>{t(name())}</span>
            <span class="amount">{t(amount())}</span>
            <progress
              aria-label={t(name())}
              value={stepProgress(props.farm)?.done ?? 0}
              max={stepProgress(props.farm)?.of ?? 1}
            />
          </div>
        )}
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
                      {t(spot.name)}
                    </button>
                  }
                >
                  <strong>{t(spot.name)}</strong>
                  <p>{t(spot.found)}</p>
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
  const t = useText();
  const step = () => currentStep(props.farm);
  const chapter = () => chapters.find(({ number }) => number === step().chapter)!;

  return (
    <>
      <article class="story">
        <h2>{t(texts.chapter(chapter().number, chapter().title))}</h2>
        <h3>{t(step().title)}</h3>
        <p>{t(step().text)}</p>
        <Show when={step().from}>{(from) => <p class="signed">{t(from())}</p>}</Show>
        <StoryTask {...props} />
      </article>
      <Show when={hasLetters(props.farm)}>
        <h2>{t(texts.letters)}</h2>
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
  const t = useText();
  const name = () => animalName(props.animal);
  const kind = () => byId(animalKinds, props.animal.kind);

  const work = () => {
    const { strokes, verb } = kind();

    return strokes > 1 ? joined(" ", verb, same(`${props.animal.strokes}/${strokes}`)) : verb;
  };

  const taste = (): Localized | null => {
    const { tried, likes } = props.animal;

    if (tried.includes(likes)) return texts.loves(byId(treats, likes).name);

    return tried.length ? texts.dislikes(tried.map((id) => byId(treats, id).name)) : null;
  };

  return (
    <li class="row">
      <Picture id={props.animal.kind} />
      <div class="row-body">
        <h3>
          {t(name())}
          <span
            class="hearts"
            role="img"
            aria-label={t(texts.fondness(props.animal.fondness, fondest))}
          >
            {"♥".repeat(props.animal.fondness)}
            <span>{"♡".repeat(fondest - props.animal.fondness)}</span>
          </span>
        </h3>
        <Show when={props.animal.home} fallback={<p>{t(texts.shy)}</p>}>
          <progress aria-label={t(texts.coatOf(name()))} value={props.animal.coat} max="1" />
        </Show>
        <Show when={taste()}>{(liking) => <p>{t(liking())}</p>}</Show>
        <div class="actions">
          <Show when={props.animal.home}>
            <Action
              ready={props.animal.coat === 1}
              label={t(joined(", ", work(), name()))}
              onPress={() => props.dispatch({ kind: "tend", animal: props.animal.id })}
            >
              {t(work())}
            </Action>
          </Show>
          <Action
            ready={props.farm.treats > 0}
            label={t(texts.treatTo(name(), byId(treats, props.treat).name))}
            onPress={() =>
              props.dispatch({ kind: "give-treat", animal: props.animal.id, treat: props.treat })
            }
          >
            {t(texts.treat)}
          </Action>
        </div>
      </div>
    </li>
  );
}

export function AnimalsPanel(props: PanelProps) {
  const t = useText();
  const [treat, setTreat] = createSignal<TreatId>("clover");
  // The shy ones are what the story is waiting for.
  const animals = () => props.farm.animals.toSorted((a, b) => Number(a.home) - Number(b.home));

  return (
    <>
      <h2 class="sr-only">{t(sectionNames.Animals)}</h2>
      <fieldset class="treat-bar">
        <legend class="sr-only">{t(texts.treatToGive)}</legend>
        <p>
          {t(texts.treats)} <strong>{t(texts.outOf(props.farm.treats, treatRoom))}</strong>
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
              {t(name)}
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
  const t = useText();

  return (
    <>
      <h2 class="sr-only">{t(sectionNames.Garden)}</h2>
      <p class="stock">
        <For each={dyes}>
          {(dye) => (
            <span>
              {t(dye.name)} <strong>{t(formatted(props.farm.fibers[dye.id]))}</strong>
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
                  {t(name)}{" "}
                  <span class="amount">
                    {amount} {t(inline(byId(materials, gives).name))}
                  </span>
                </h3>
                <progress aria-label={t(texts.grown(name))} value={props.farm.garden[id]} max="1" />
                <div class="actions">
                  <Action
                    ready={props.farm.garden[id] === 1}
                    label={t(texts.pickCrop(name))}
                    onPress={() => props.dispatch({ kind: "pick", crop: id })}
                  >
                    {t(texts.pick)}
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
  const t = useText();
  const speed = () => workSpeed(props.farm);

  const needs = (id: RecipeId) => {
    const wanted: Partial<Record<string, number>> = byId(recipes, id).needs;

    return materials
      .filter((material) => wanted[material.id])
      .map((material) => `${wanted[material.id]} ${t(inline(material.name))}`)
      .join(", ");
  };

  return (
    <Show when={knownRecipes(props.farm).length} fallback={<p>{t(texts.noWoolYet)}</p>}>
      <section class="bench" aria-label={t(texts.workbench)}>
        <h2>
          {t(texts.workbench)}{" "}
          <span class="amount">
            {t(texts.outOf(props.farm.bench.length, benchRoom(props.farm)))}
          </span>
        </h2>
        <Show when={props.farm.bench[0]}>
          {(work) => (
            <div class="task">
              <span>{t(byId(recipes, work().recipe).name)}</span>
              <span class="amount">{minutes(work().left / speed())}</span>
              <progress
                aria-label={t(byId(recipes, work().recipe).name)}
                value={byId(recipes, work().recipe).work - work().left}
                max={byId(recipes, work().recipe).work}
              />
            </div>
          )}
        </Show>
        <Show when={props.farm.bench.length > 1}>
          <p>
            {t(texts.next)}{" "}
            {props.farm.bench
              .slice(1)
              .map(({ recipe }) => t(inline(byId(recipes, recipe).name)))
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
                  {t(name)} <span class="amount">{t(texts.ready(props.farm.goods[id]))}</span>
                </h3>
                <p>
                  {needs(id)} · {minutes(work / speed())}
                </p>
                <div class="actions">
                  <Action
                    ready={canCraft(props.farm, id)}
                    label={t(texts.craftRecipe(name))}
                    onPress={() => props.dispatch({ kind: "craft", recipe: id })}
                  >
                    {t(texts.craft)}
                  </Action>
                  <Show when={props.farm.helpers["yarn-shop"] && salePrice(props.farm, id)}>
                    <Action
                      ready={props.farm.goods[id] > 0}
                      label={t(texts.sellRecipe(salePrice(props.farm, id), name))}
                      onPress={() => props.dispatch({ kind: "sell", recipe: id })}
                    >
                      {t(texts.sell(salePrice(props.farm, id)))}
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
  const t = useText();

  return (
    <Show when={offers(props.farm).length} fallback={<p>{t(texts.marketClosed)}</p>}>
      <h2 class="sr-only">{t(sectionNames.Market)}</h2>
      <ul>
        <For each={offers(props.farm)} keyed={(offer) => offer.id}>
          {(offer) => (
            <li class="row">
              <Picture id={offer().id} />
              <div class="row-body">
                <h3>
                  {t(offer().name)}{" "}
                  <span class="amount">{t(texts.outOf(offer().owned, offer().room))}</span>
                </h3>
                <p>{t(offer().effect)}</p>
                <Show when={offer().owned < offer().room}>
                  <div class="actions">
                    <Action
                      ready={props.farm.buttons >= offer().price}
                      label={t(joined(", ", texts.buy(offer().price), inline(offer().name)))}
                      onPress={() => props.dispatch({ kind: "buy", offer: offer().id })}
                    >
                      {t(texts.buy(offer().price))}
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
  const t = useText();
  const past = () => story.slice(0, stepIndex(props.farm.step));
  const friends = () => people.filter(({ id }) => props.farm.helped[id]);
  const made = () => recipes.filter(({ id }) => props.farm.made[id]);

  return (
    <div class="book">
      <h2>
        {t(texts.tapestry)}{" "}
        <span class="amount">{t(texts.outOf(panels(props.farm).length, tapestrySize))}</span>
      </h2>
      <ol class="tapestry">
        <For each={Array.from({ length: tapestrySize }, (_, index) => index)}>
          {(index) => (
            <li class={{ home: index < panels(props.farm).length }}>
              <Show
                when={panels(props.farm)[index]}
                fallback={<span class="sr-only">{t(texts.missing)}</span>}
              >
                {(panel) => t(panel())}
              </Show>
            </li>
          )}
        </For>
      </ol>
      <Show when={friends().length}>
        <h2>{t(texts.friends)}</h2>
        <ul class="entries">
          <For each={friends()}>
            {({ id, name, role }) => (
              <li>
                <strong>{t(name)}</strong>
                <span>{t(role)}</span>
                <span class="amount">{t(texts.helped(props.farm.helped[id]))}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={made().length}>
        <h2>{t(texts.handmade)}</h2>
        <ul class="entries">
          <For each={made()}>
            {({ id, name }) => (
              <li>
                <strong>{t(name)}</strong>
                <span class="amount">{t(texts.times(props.farm.made[id]))}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={past().length}>
        <details>
          <summary>{t(texts.storySoFar)}</summary>
          <For each={past()}>
            {({ title, text }) => (
              <>
                <h3>{t(title)}</h3>
                <p>{t(text)}</p>
              </>
            )}
          </For>
        </details>
      </Show>
      <Show when={props.farm.keepsakes.length}>
        <details>
          <summary>{t(texts.oldDays(props.farm.keepsakes.length))}</summary>
          <p>
            {keepsakes
              .filter(({ id }) => props.farm.keepsakes.includes(id))
              .map(({ name }) => `★ ${t(name)}`)
              .join(", ")}
          </p>
        </details>
      </Show>
    </div>
  );
}
