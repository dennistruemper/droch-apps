import type { Statistics } from "../contracts/index.ts";

// Geometry of the circle that shows which apps the same accounts use. Each app is a
// rim segment; a ribbon between two apps is as wide as the accounts they share.

type Combinations = Statistics["combinations"];

export type Segment = {
  app: string;
  accounts: number;
  path: string;
  label: { x: number; y: number; anchor: "start" | "middle" | "end"; lift: number };
};

export type Ribbon = {
  apps: readonly [string, string];
  shared: number;
  /** The app with fewer accounts, which colors the ribbon while nothing is selected. */
  smaller: string;
  path: string;
};

const center = { x: 300, y: 215 };
const radius = 160;
const rim = 18;
const gap = 0.07;
const fullCircle = 2 * Math.PI;

/** Share of accounts per number of apps used: index 0 is one app. */
export function appsPerAccount(combinations: Combinations) {
  const counts: number[] = [];

  for (const { apps, accounts } of combinations) {
    while (counts.length < apps.length) counts.push(0);
    counts[apps.length - 1]! += accounts;
  }

  const total = counts.reduce((sum, count) => sum + count, 0);

  return counts.map((count) => count / total);
}

/** Accounts per app, and per pair of apps in both directions. */
function sharing(combinations: Combinations) {
  const users = new Map<string, number>();
  const pairs = new Map<string, number>();

  for (const { apps, accounts } of combinations)
    for (const app of apps) {
      users.set(app, (users.get(app) ?? 0) + accounts);

      for (const other of apps)
        if (other !== app) {
          const key = `${app}\n${other}`;
          pairs.set(key, (pairs.get(key) ?? 0) + accounts);
        }
    }

  return { users, shared: (a: string, b: string) => pairs.get(`${a}\n${b}`) ?? 0 };
}

/** Puts the apps that share the most accounts next to each other. */
export function circleOrder(apps: string[], shared: (a: string, b: string) => number) {
  const [first, ...others] = apps;

  if (!first) return [];

  // Trying every order is instant for up to eight apps; beyond that, always continue
  // with the app that shares the most with the previous one.
  if (apps.length > 8) {
    const order = [first];
    const left = new Set(others);

    while (left.size) {
      const previous = order.at(-1)!;
      const next = [...left].reduce((a, b) => (shared(previous, b) > shared(previous, a) ? b : a));

      order.push(next);
      left.delete(next);
    }

    return order;
  }

  let best = { order: apps, score: -1 };

  const extend = (order: string[], left: string[], score: number) => {
    if (!left.length) {
      const closed = score + shared(order.at(-1)!, first);

      if (closed > best.score) best = { order, score: closed };

      return;
    }

    for (const app of left)
      extend(
        [...order, app],
        left.filter((other) => other !== app),
        score + shared(order.at(-1)!, app),
      );
  };

  extend([first], others, 0);

  return best.order;
}

function point(distance: number, angle: number) {
  const x = center.x + distance * Math.sin(angle);
  const y = center.y - distance * Math.cos(angle);

  return `${x.toFixed(1)} ${y.toFixed(1)}`;
}

function arc(distance: number, from: number, to: number) {
  const large = Math.abs(to - from) > Math.PI ? 1 : 0;

  return `A${distance} ${distance} 0 ${large} ${to > from ? 1 : 0} ${point(distance, to)}`;
}

function label(angle: number): Segment["label"] {
  const distance = radius + rim + 12;
  const side = Math.sin(angle);

  return {
    x: center.x + distance * side,
    y: center.y - distance * Math.cos(angle),
    anchor: Math.abs(side) < 0.3 ? "middle" : side > 0 ? "start" : "end",
    // Lines of text above the point: two at the top of the circle, none at the bottom.
    lift: 1 + Math.cos(angle),
  };
}

export function circle(combinations: Combinations): { segments: Segment[]; ribbons: Ribbon[] } {
  const { users, shared } = sharing(combinations);
  const order = circleOrder([...users.keys()], shared);

  const widths = order.map((app) => order.reduce((sum, other) => sum + shared(app, other), 0));
  const sharedTotal = widths.reduce((sum, width) => sum + width, 0);
  // An app that shares nothing still gets a visible segment.
  const sizes = widths.map((width) => Math.max(width, sharedTotal * 0.03, 1));
  const unit = (fullCircle - gap * order.length) / sizes.reduce((sum, size) => sum + size, 0);

  const ends = new Map<string, { from: number; to: number }>();
  const segments: Segment[] = [];
  let angle = (-sizes[0]! * unit) / 2;

  for (const [index, app] of order.entries()) {
    const from = angle;
    const to = from + sizes[index]! * unit;
    let end = from + ((sizes[index]! - widths[index]!) * unit) / 2;

    // Ribbon ends run from the previous app backwards, so neighbors do not cross.
    for (let step = 1; step < order.length; step++) {
      const other = order[(index + order.length - step) % order.length]!;
      const width = shared(app, other) * unit;

      ends.set(`${app}\n${other}`, { from: end, to: end + width });
      end += width;
    }

    segments.push({
      app,
      accounts: users.get(app)!,
      path:
        `M${point(radius + 3, from)} ${arc(radius + 3, from, to)} ` +
        `L${point(radius + rim, to)} ${arc(radius + rim, to, from)}Z`,
      label: label((from + to) / 2),
    });
    angle = to + gap;
  }

  const middle = `${center.x} ${center.y}`;

  const ribbons = order
    .flatMap((a, index) =>
      order.slice(index + 1).flatMap((b): Ribbon[] => {
        if (!shared(a, b)) return [];
        const start = ends.get(`${a}\n${b}`)!;
        const end = ends.get(`${b}\n${a}`)!;

        return [
          {
            apps: [a, b],
            shared: shared(a, b),
            smaller: users.get(a)! < users.get(b)! ? a : b,
            path:
              `M${point(radius, start.from)} ${arc(radius, start.from, start.to)} ` +
              `Q${middle} ${point(radius, end.from)} ${arc(radius, end.from, end.to)} ` +
              `Q${middle} ${point(radius, start.from)}Z`,
          },
        ];
      }),
    )
    // Thin ribbons are drawn last, so wide ones do not hide them.
    .toSorted((a, b) => b.shared - a.shared);

  return { segments, ribbons };
}

const fixedColors: Record<string, number> = { kunludo: 0, vortoj: 1, vigla: 2 };
const colorCount = 7;

/** A color per app that does not depend on the circle's order; null when none is left. */
export function appColors(apps: string[]) {
  const colors = new Map<string, number | null>();

  const free = Array.from({ length: colorCount }, (_, index) => index).filter(
    (c) => !Object.values(fixedColors).includes(c),
  );

  for (const app of apps) colors.set(app, fixedColors[app] ?? free.shift() ?? null);

  return colors;
}
