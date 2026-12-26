import { createSignal, For, Show } from "solid-js";
import {
  achievements,
  formatNumber,
  goalHint,
  goalProgress,
  price,
  producers,
  projects,
  upgrades,
  type Achievement,
  type Game,
} from "../domain/index.ts";
import type { Message } from "./game-model.ts";

const image = (id: string) => `/fiber-empire/images/${id}.png`;

function Card(props: {
  image?: string;
  name: string;
  description: string;
  cost: string;
  output?: string;
  owned?: number;
  affordable: boolean;
  onBuy: () => void;
}) {
  return (
    <li>
      <button
        class="card"
        type="button"
        aria-disabled={props.affordable ? "false" : "true"}
        onClick={() => props.onBuy()}
      >
        <Show when={props.image}>{(src) => <img src={src()} alt="" width="64" height="48" />}</Show>
        <span class="card-body">
          <span class="card-line">
            <strong>{props.name}</strong>
            <Show when={props.owned}>{(owned) => <span class="owned">×{owned()}</span>}</Show>
          </span>
          <span>{props.description}</span>
          <span class="card-line">
            <strong class="cost">{props.cost}</strong>
            <span>{props.output}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

function AchievementRow(props: { achievement: Achievement; game: Game }) {
  const unlocked = () => props.game.achievements.includes(props.achievement.id);
  const progress = () => goalProgress(props.achievement.goal, props.game);

  return (
    <li class={["achievement", { unlocked: unlocked() }]}>
      <Show
        when={unlocked()}
        fallback={
          <>
            <span>{goalHint(props.achievement.goal)}</span>
            <progress
              aria-label={goalHint(props.achievement.goal)}
              value={progress().current}
              max={progress().target}
            />
            <span class="amount">
              {formatNumber(progress().current)} / {formatNumber(progress().target)}
            </span>
          </>
        }
      >
        <strong>★ {props.achievement.name}</strong>
        <span>{props.achievement.description}</span>
      </Show>
    </li>
  );
}

const sections = ["Producers", "Projects", "Upgrades", "Progress"] as const;

export function Shop(props: { game: Game; dispatch: (message: Message) => void }) {
  const [section, setSection] = createSignal<(typeof sections)[number]>("Producers");
  const open = () => upgrades.filter(({ id }) => !props.game.upgrades.includes(id));
  const affordable = () => open().filter(({ cost }) => props.game.stitches >= cost).length;

  return (
    <div class="shop">
      <nav class="sections" aria-label="Shop">
        <For each={sections}>
          {(name) => (
            <button
              type="button"
              aria-pressed={section() === name ? "true" : "false"}
              onClick={() => setSection(name)}
            >
              {name}
              <Show when={name === "Upgrades" && affordable()}>
                <span class="ready">
                  {affordable()}
                  <span class="sr-only"> affordable</span>
                </span>
              </Show>
            </button>
          )}
        </For>
      </nav>
      {/* Focusable, so the list can be scrolled with the keyboard. */}
      <section class="shop-list" aria-label={section()} tabindex="0">
        <Show when={section() === "Producers"}>
          <ul>
            <For each={producers}>
              {(item) => {
                const cost = () => price(item, props.game.producers[item.id]);

                return (
                  <Card
                    image={image(item.id)}
                    name={item.name}
                    description={item.description}
                    cost={`${formatNumber(cost())} fiber`}
                    output={`+${formatNumber(item.baseOutput)} fiber/s`}
                    owned={props.game.producers[item.id]}
                    affordable={props.game.fiber >= cost()}
                    onBuy={() => props.dispatch({ kind: "buy-producer", id: item.id })}
                  />
                );
              }}
            </For>
          </ul>
        </Show>
        <Show when={section() === "Projects"}>
          <ul>
            <For each={projects}>
              {(item) => {
                const cost = () => price(item, props.game.projects[item.id]);

                return (
                  <Card
                    image={image(item.id)}
                    name={item.name}
                    description={item.description}
                    cost={`${formatNumber(cost())} fiber`}
                    output={`+${formatNumber(item.baseOutput)} stitches/s`}
                    owned={props.game.projects[item.id]}
                    affordable={props.game.fiber >= cost()}
                    onBuy={() => props.dispatch({ kind: "buy-project", id: item.id })}
                  />
                );
              }}
            </For>
          </ul>
        </Show>
        <Show when={section() === "Upgrades"}>
          <Show when={open().length} fallback={<p>You own every upgrade.</p>}>
            <ul>
              <For each={open()}>
                {(item) => (
                  <Card
                    name={item.name}
                    description={item.description}
                    cost={`${formatNumber(item.cost)} stitches`}
                    affordable={props.game.stitches >= item.cost}
                    onBuy={() => props.dispatch({ kind: "buy-upgrade", id: item.id })}
                  />
                )}
              </For>
            </ul>
          </Show>
        </Show>
        <Show when={section() === "Progress"}>
          <dl class="stats">
            <div>
              <dt>Fiber gathered</dt>
              <dd>{formatNumber(props.game.totalFiber)}</dd>
            </div>
            <div>
              <dt>Stitches made</dt>
              <dd>{formatNumber(props.game.totalStitches)}</dd>
            </div>
            <div>
              <dt>Clicks</dt>
              <dd>{formatNumber(props.game.clicks)}</dd>
            </div>
            <div>
              <dt>Achievements</dt>
              <dd>
                {props.game.achievements.length} / {achievements.length}
              </dd>
            </div>
          </dl>
          <ul>
            <For each={achievements}>
              {(item) => <AchievementRow achievement={item} game={props.game} />}
            </For>
          </ul>
        </Show>
      </section>
    </div>
  );
}
