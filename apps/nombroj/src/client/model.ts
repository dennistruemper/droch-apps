import type { AppStatistics, Statistics } from "../contracts/index.ts";

export type Model = {
  request:
    | { kind: "loading"; id: number }
    | { kind: "loaded"; statistics: Statistics }
    | { kind: "forbidden"; message: string }
    | { kind: "failed"; message: string };
  /** The row whose details are open: an app ID, `all`, or null. */
  open: string | null;
  nextId: number;
};

export type Message =
  | { kind: "reload" }
  | { kind: "loaded"; id: number; statistics: Statistics }
  | { kind: "failed"; id: number; status: number; message: string }
  | { kind: "toggle"; app: string };

export type Command = { kind: "fetch"; id: number };

export type Transition = { model: Model; commands: Command[] };

export function init(): Transition {
  return {
    model: { request: { kind: "loading", id: 1 }, open: null, nextId: 2 },
    commands: [{ kind: "fetch", id: 1 }],
  };
}

export function update(model: Model, message: Message): Transition {
  switch (message.kind) {
    case "reload": {
      if (model.request.kind === "loading") return { model, commands: [] };
      const id = model.nextId;

      return {
        model: { ...model, request: { kind: "loading", id }, nextId: id + 1 },
        commands: [{ kind: "fetch", id }],
      };
    }

    case "loaded":
    case "failed": {
      // A late answer to a replaced request is ignored.
      if (model.request.kind !== "loading" || model.request.id !== message.id)
        return { model, commands: [] };

      if (message.kind === "loaded") return { model: { ...model, request: message }, commands: [] };

      return {
        model: {
          ...model,
          request: {
            kind: message.status === 403 ? "forbidden" : "failed",
            message: message.message,
          },
        },
        commands: [],
      };
    }

    case "toggle":
      return {
        model: { ...model, open: model.open === message.app ? null : message.app },
        commands: [],
      };
  }
}

/** All apps added together; a visitor of two apps counts in both. */
export function allApps(statistics: Statistics): AppStatistics {
  const sum = (rows: AppStatistics["paths"][]) => {
    const totals = new Map<string, number>();

    for (const row of rows.flat()) totals.set(row.key, (totals.get(row.key) ?? 0) + row.views);

    return [...totals]
      .map(([key, views]) => ({ key, views }))
      .toSorted((a, b) => b.views - a.views || a.key.localeCompare(b.key))
      .slice(0, 10);
  };

  const first = statistics.apps[0]?.days ?? [];

  return {
    id: "all",
    title: "All apps",
    since:
      statistics.apps
        .flatMap((app) => app.since ?? [])
        .toSorted()
        .at(0) ?? null,
    days: first.map(({ day }, index) => ({
      day,
      visitors: statistics.apps.reduce((total, app) => total + (app.days[index]?.visitors ?? 0), 0),
      views: statistics.apps.reduce((total, app) => total + (app.days[index]?.views ?? 0), 0),
      signedIn: statistics.apps.reduce((total, app) => total + (app.days[index]?.signedIn ?? 0), 0),
    })),
    accounts: statistics.accounts,
    paths: sum(statistics.apps.map((app) => app.paths)),
    referrers: sum(statistics.apps.map((app) => app.referrers)),
    devices: {
      mobile: statistics.apps.reduce((total, app) => total + app.devices.mobile, 0),
      desktop: statistics.apps.reduce((total, app) => total + app.devices.desktop, 0),
    },
  };
}

/**
 * Average visitors per day over the last `count` days, or since counting started.
 * A sum would read like a number of people, but returning visitors are not recognized.
 */
export function visitorsPerDay(app: AppStatistics, count: number) {
  const days = app.days.slice(-count).filter(({ day }) => app.since !== null && day >= app.since);

  return days.length ? days.reduce((sum, day) => sum + day.visitors, 0) / days.length : 0;
}

/**
 * Signed-in accounts per visitor, both counted once per app and day. Apps without
 * sign-in are left out; null when there is nothing to compare.
 */
export function signedInShare(apps: AppStatistics[]) {
  const days = apps.filter((app) => app.accounts).flatMap((app) => app.days);
  const visitors = days.reduce((sum, day) => sum + day.visitors, 0);

  return visitors ? days.reduce((sum, day) => sum + day.signedIn, 0) / visitors : null;
}
