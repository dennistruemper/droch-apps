import * as v from "valibot";
import { render } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import { createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { Account } from "@repo/shared/account";
import type { User } from "@repo/shared/contracts/auth";
import { AppAppearance } from "@repo/shared/settings";
import { createRouter, useLocation } from "@solidjs/router";
import {
  appDefinition,
  statisticsSchema,
  type AppStatistics,
  type Statistics,
} from "../contracts/index.ts";
import { AcrossApps } from "./across.tsx";
import { Objections } from "./objections.tsx";
import {
  allApps,
  init,
  signedInShare,
  update,
  visitorsPerDay,
  type Command,
  type Message,
  type Model,
  type Transition,
} from "./model.ts";
import "@repo/shared/styles";
import "./nombroj.css";

async function fetchStatistics(command: Command, signal: AbortSignal): Promise<Message> {
  try {
    const response = await fetch("/api/nombroj/statistics", { signal });
    const data: unknown = await response.json();

    if (!response.ok) {
      const error =
        data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : "Could not load the statistics.";

      return { kind: "failed", id: command.id, status: response.status, message: error };
    }

    return { kind: "loaded", id: command.id, statistics: v.parse(statisticsSchema, data) };
  } catch {
    return {
      kind: "failed",
      id: command.id,
      status: 0,
      message: "Could not load the statistics. Check your connection and try again.",
    };
  }
}

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { style: "percent" });

/** Small averages keep one decimal, so an app with few visitors does not read as 0. */
const average = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value);

function Bars(props: { app: AppStatistics; label?: string }) {
  const height = 120;
  const peak = () => Math.max(1, ...props.app.days.flatMap((day) => [day.visitors, day.signedIn]));
  const bar = (count: number) => (count / peak()) * height;

  return (
    <svg
      class="nombroj-bars"
      viewBox={`0 0 ${props.app.days.length * 10} ${height}`}
      preserveAspectRatio="none"
      {...(props.label ? { role: "img", "aria-label": props.label } : { "aria-hidden": "true" })}
    >
      <For each={props.app.days}>
        {(day, index) => (
          <g>
            <title>
              {`${day.day}: ${day.visitors} visitors, ${day.views} views` +
                (props.app.accounts ? `, ${day.signedIn} signed in` : "")}
            </title>
            <rect class="nombroj-hit" x={index() * 10} width={10} height={height} />
            <rect
              class="nombroj-visitors"
              x={index() * 10 + 1}
              y={height - bar(day.visitors)}
              width={8}
              height={bar(day.visitors)}
            />
            <rect
              x={index() * 10 + 1}
              y={height - bar(day.signedIn)}
              width={8}
              height={bar(day.signedIn)}
            />
          </g>
        )}
      </For>
    </svg>
  );
}

function Ranking(props: { title: string; rows: AppStatistics["paths"]; empty: string }) {
  return (
    <section>
      <h2>{props.title}</h2>
      <Show when={props.rows.length} fallback={<p>{props.empty}</p>}>
        <table>
          <tbody>
            <For each={props.rows}>
              {(row) => (
                <tr>
                  <td>{row.key}</td>
                  <td>{number.format(row.views)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </section>
  );
}

function Details(props: { app: AppStatistics }) {
  const first = () => props.app.days[0]?.day;
  const last = () => props.app.days.at(-1)?.day;

  return (
    <div class="nombroj-details">
      <Show when={props.app.accounts}>
        {(accounts) => (
          <>
            <p>
              {number.format(accounts().active)} of {number.format(accounts().total)} accounts
              active in the last 30 days
            </p>
            <p class="nombroj-legend">
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <rect class="nombroj-visitors" width={10} height={10} />
              </svg>
              Visitors
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <rect width={10} height={10} />
              </svg>
              Signed in
            </p>
          </>
        )}
      </Show>
      <figure>
        <Bars
          app={props.app}
          label={`${props.app.accounts ? "Visitors and signed-in accounts" : "Visitors"} per day, ${first()} to ${last()}`}
        />
        <figcaption>
          <span>{first()}</span>
          <span>{last()}</span>
        </figcaption>
      </figure>
      <p>
        Mobile {number.format(props.app.devices.mobile)} · Desktop{" "}
        {number.format(props.app.devices.desktop)}
      </p>
      <div class="nombroj-rankings">
        <Ranking title="Pages" rows={props.app.paths} empty="No page views yet." />
        <Ranking
          title="Referrers"
          rows={props.app.referrers}
          empty="No visits from other sites yet."
        />
      </div>
    </div>
  );
}

function Overview(props: {
  statistics: Statistics;
  open: string | null;
  toggle: (app: string) => void;
}) {
  const rows = () => [
    { app: allApps(props.statistics), share: signedInShare(props.statistics.apps) },
    ...props.statistics.apps.map((app) => ({ app, share: signedInShare([app]) })),
  ];

  return (
    <>
      <table class="nombroj-overview">
        <thead>
          <tr>
            <th scope="col">App</th>
            <th scope="col" class="nombroj-wide">
              Last 30 days
            </th>
            <th scope="col">Visitors today</th>
            <th scope="col" class="nombroj-wide">
              Visitors per day, 7 days
            </th>
            <th scope="col">Visitors per day</th>
            <th scope="col">Signed in</th>
            <th scope="col">Accounts</th>
          </tr>
        </thead>
        <tbody>
          <For each={rows()}>
            {({ app, share }) => (
              <>
                <tr class={props.open === app.id ? "nombroj-open" : ""}>
                  <th scope="row">
                    <button
                      type="button"
                      aria-expanded={props.open === app.id ? "true" : "false"}
                      onClick={() => props.toggle(app.id)}
                    >
                      {app.title}
                    </button>
                  </th>
                  <td class="nombroj-wide">
                    <Bars app={app} />
                  </td>
                  <td>{number.format(app.days.at(-1)?.visitors ?? 0)}</td>
                  <td class="nombroj-wide">{average(visitorsPerDay(app, 7))}</td>
                  <td>{average(visitorsPerDay(app, 30))}</td>
                  <td>{share === null ? "–" : percent.format(share)}</td>
                  <td>{app.accounts ? number.format(app.accounts.total) : "–"}</td>
                </tr>
                <Show when={props.open === app.id}>
                  <tr class="nombroj-open">
                    <td colspan={7}>
                      <Details app={app} />
                    </td>
                  </tr>
                </Show>
              </>
            )}
          </For>
        </tbody>
      </table>
      <p>
        <small>
          Visitors per day and the signed-in share cover the last 30 days. Visitors include
          unrecognized bots.
        </small>
      </p>
    </>
  );
}

const pages = [
  { path: "/nombroj/", title: "Apps" },
  { path: "/nombroj/across/", title: "Across apps" },
  { path: "/nombroj/objections/", title: "Objections" },
] as const;

function Dashboard() {
  let current: Model = init().model;
  const [model, setModel] = createSignal(current);
  const controller = new AbortController();

  function dispatch(message: Message) {
    if (!controller.signal.aborted) apply(update(current, message));
  }

  function apply(transition: Transition) {
    current = transition.model;
    setModel(current);

    for (const command of transition.commands)
      void fetchStatistics(command, controller.signal).then(dispatch);
  }

  onSettled(() => {
    apply(init());

    return () => controller.abort();
  });

  const statistics = () => {
    const request = model().request;

    return request.kind === "loaded" ? request.statistics : null;
  };

  const problem = () => {
    const request = model().request;

    return request.kind === "failed" || request.kind === "forbidden" ? request : null;
  };

  const location = useLocation();

  const currentPage = () =>
    pages.find((page) => `${location.pathname}/`.startsWith(page.path) && page !== pages[0]) ??
    pages[0];

  return (
    <>
      <nav aria-label="Statistics">
        <For each={pages}>
          {(page) => (
            <a href={page.path} aria-current={currentPage() === page ? "page" : undefined}>
              {page.title}
            </a>
          )}
        </For>
      </nav>
      <Show when={problem()}>
        {(request) => (
          <div role="alert">
            <p>{request().message}</p>
            <Show when={request().kind === "failed"}>
              <button type="button" onClick={() => dispatch({ kind: "reload" })}>
                Try again
              </button>
            </Show>
          </div>
        )}
      </Show>
      <Show when={model().request.kind === "loading"}>
        <p>Loading statistics…</p>
      </Show>
      <Show when={statistics()}>
        {(loaded) => (
          <Switch>
            <Match when={currentPage().title === "Apps"}>
              <Overview
                statistics={loaded()}
                open={model().open}
                toggle={(app) => dispatch({ kind: "toggle", app })}
              />
            </Match>
            <Match when={currentPage().title === "Across apps"}>
              <AcrossApps statistics={loaded()} />
            </Match>
            <Match when={currentPage().title === "Objections"}>
              <Objections />
            </Match>
          </Switch>
        )}
      </Show>
    </>
  );
}

function layout(user: () => User | null, signOut: () => Promise<void>, content: JSX.Element) {
  return (
    <>
      <header class="nombroj-header">
        <a href="/">Droch apps</a>
        <Show when={user()}>
          {(signedIn) => (
            <span>
              {signedIn().name}{" "}
              <button type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </span>
          )}
        </Show>
      </header>
      <main class="nombroj-main">
        <h1>Nombroj</h1>
        {content}
      </main>
    </>
  );
}

// One route for all pages, so switching between them keeps the loaded statistics.
const Router = createRouter({
  base: "/nombroj",
  routes: [
    { path: "*page", component: () => <Account layout={layout}>{() => <Dashboard />}</Account> },
  ],
});

const element = document.getElementById("app");

if (!element) throw new Error("Missing app mount element");

render(
  () => (
    <AppAppearance appId={appDefinition.id} defaults={appDefinition.themes}>
      <Router />
    </AppAppearance>
  ),
  element,
);
