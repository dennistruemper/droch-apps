import { createSignal, For, Show } from "solid-js";
import type { Statistics } from "../contracts/index.ts";
import { appColors, appsPerAccount, circle, type Ribbon } from "./combinations.ts";

const percent = new Intl.NumberFormat("en", { style: "percent" });

const accountCount = (count: number) => `${count} ${count === 1 ? "account" : "accounts"}`;

type Highlight = { kind: "app"; app: string } | { kind: "pair"; ribbon: Ribbon };

/** Which apps the same accounts use. */
export function AcrossApps(props: { statistics: Statistics }) {
  const [pinned, setPinned] = createSignal<string | null>(null);
  const [hovered, setHovered] = createSignal<Highlight | null>(null);

  const drawing = () => circle(props.statistics.combinations);
  const shares = () => appsPerAccount(props.statistics.combinations);

  const colors = () =>
    appColors(props.statistics.apps.flatMap((app) => (app.accounts ? app.id : [])));

  const title = (id: string) => props.statistics.apps.find((app) => app.id === id)?.title ?? id;

  const highlight = (): Highlight | null => {
    const app = pinned();

    return hovered() ?? (app === null ? null : { kind: "app", app });
  };

  const color = (app: string) => {
    const index = colors().get(app) ?? null;

    return index === null ? "" : `nombroj-color-${index}`;
  };

  const shared = (a: string, b: string) =>
    drawing().ribbons.find(({ apps }) => apps.includes(a) && apps.includes(b))?.shared ?? 0;

  /** Whether the highlight includes a ribbon; null without a highlight. */
  const active = (ribbon: Ribbon) => {
    const current = highlight();

    if (!current) return null;

    return current.kind === "pair"
      ? current.ribbon.path === ribbon.path
      : ribbon.apps.includes(current.app);
  };

  /** A highlighted app's ribbons take the color of the app at their other end. */
  const ribbonColor = (ribbon: Ribbon) => {
    const current = highlight();

    if (current?.kind !== "app" || !ribbon.apps.includes(current.app)) return color(ribbon.smaller);

    return color(ribbon.apps[0] === current.app ? ribbon.apps[1] : ribbon.apps[0]);
  };

  const sharedWithHighlight = (app: string) => {
    const current = highlight();

    if (!current) return null;

    if (current.kind === "pair")
      return current.ribbon.apps.includes(app) ? current.ribbon.shared : 0;

    return current.app === app ? null : shared(current.app, app);
  };

  /** Starts with the visible text, so voice control finds the app by it. */
  const description = (app: string, accounts: number, common: number | null) =>
    [
      `${title(app)} ${common ? `${common} shared, ` : ""}${accountCount(accounts)}`,
      ...drawing().ribbons.flatMap(({ apps, shared: count }) => {
        if (!apps.includes(app)) return [];

        return `${count} also use ${title(apps[0] === app ? apps[1] : apps[0])}`;
      }),
    ].join(", ");

  const state = (on: boolean | null) =>
    on === null ? "" : on ? "nombroj-highlighted" : "nombroj-faded";

  return (
    <Show
      when={props.statistics.combinations.length}
      fallback={<p>No account has used an app yet.</p>}
    >
      <p>{accountCount(props.statistics.accounts.active)} active in the last 30 days</p>
      <section>
        <h2>How many apps an account uses</h2>
        <ol class="nombroj-shares">
          <For each={shares()}>
            {(share, index) => (
              <li>
                <strong>{percent.format(share)}</strong>
                <svg viewBox="0 0 24 88" aria-hidden="true">
                  <rect
                    y={88 - Math.max(2, (share / Math.max(...shares())) * 88)}
                    width={24}
                    height={Math.max(2, (share / Math.max(...shares())) * 88)}
                  />
                </svg>
                {index() + 1} {index() ? "apps" : "app"}
              </li>
            )}
          </For>
        </ol>
      </section>
      <section>
        <h2>Used together</h2>
        <Show
          when={drawing().ribbons.length}
          fallback={<p>No account has used more than one app yet.</p>}
        >
          <svg
            class="nombroj-circle"
            viewBox="-30 -25 660 490"
            role="group"
            aria-label="Apps used by the same accounts"
          >
            <For each={drawing().ribbons}>
              {(ribbon) => (
                <path
                  class={`nombroj-ribbon ${ribbonColor(ribbon)} ${state(active(ribbon))}`}
                  d={ribbon.path}
                  onPointerEnter={() => setHovered({ kind: "pair", ribbon })}
                  onPointerLeave={() => setHovered(null)}
                >
                  <title>
                    {`${title(ribbon.apps[0])} + ${title(ribbon.apps[1])}: ${accountCount(ribbon.shared)}`}
                  </title>
                </path>
              )}
            </For>
            <For each={drawing().segments}>
              {(segment) => {
                const common = () => sharedWithHighlight(segment.app);
                const toggle = () => setPinned(pinned() === segment.app ? null : segment.app);

                return (
                  <g
                    class={`nombroj-app ${color(segment.app)} ${common() === 0 ? "nombroj-faded" : ""}`}
                    role="button"
                    tabindex={0}
                    aria-pressed={pinned() === segment.app ? "true" : "false"}
                    aria-label={description(segment.app, segment.accounts, common())}
                    onPointerEnter={() => setHovered({ kind: "app", app: segment.app })}
                    onPointerLeave={() => setHovered(null)}
                    onFocus={(event) => {
                      // A tap also focuses; only keyboard focus acts like hovering.
                      if (event.currentTarget.matches(":focus-visible"))
                        setHovered({ kind: "app", app: segment.app });
                    }}
                    onBlur={() => setHovered(null)}
                    onClick={toggle}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      toggle();
                    }}
                  >
                    <path d={segment.path} />
                    <text y={segment.label.y} text-anchor={segment.label.anchor}>
                      <tspan x={segment.label.x} dy={`${1 - segment.label.lift * 1.05}em`}>
                        {title(segment.app)}
                      </tspan>{" "}
                      <tspan class="nombroj-count" x={segment.label.x} dy="1.25em">
                        {common() ? `${common()} shared` : segment.accounts}
                      </tspan>
                    </text>
                  </g>
                );
              }}
            </For>
          </svg>
        </Show>
      </section>
    </Show>
  );
}
