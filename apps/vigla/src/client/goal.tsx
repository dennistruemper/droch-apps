import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useParams } from "@solidjs/router";
import {
  addDays,
  cellFor,
  countedTestDays,
  schedule,
  testDayHistory,
  testDayStanding,
  trackName,
  trackSummary,
  trainingDistribution,
  weekStart,
  type Goal,
  type Projection,
  type Result,
  type TestDay,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { chartGeometry, type ChartSeries } from "./chart.ts";
import { CorrectSheet } from "./correct-sheet.tsx";
import { GoalSheet } from "./goal-sheet.tsx";
import { ChangeText } from "./change.tsx";
import { dateText, formatValue, unitText, valueText, weightLabel } from "./format.ts";

const kindLabel = {
  score: "Rubric score",
  duration: "Duration, seconds",
  reps: "Repetitions",
} as const;

type Entry = { date: string; skipped: true } | { date: string; skipped: false; result: Result };

type Row =
  | {
      kind: "day";
      day: TestDay;
      result: Result | null;
      reason: string | null;
      /** Counted for its test week, an extra one in a week that counts another, or open. */
      standing: "counted" | "extra" | "in-progress";
    }
  | { kind: "missed"; week: string };

function trackSeries(
  projection: Projection,
  trackId: string,
  goal: Goal | null,
  today: string,
  alt: boolean,
): ChartSeries {
  // Like the headline, the chart shows completed test days that count for their week.
  const entries = countedTestDays(projection).flatMap((day): Entry[] => {
    const cell = cellFor(projection, day, trackId);

    if (cell.kind === "skipped") return [{ date: day.date, skipped: true }];

    return cell.kind === "result" ? [{ date: day.date, skipped: false, result: cell.result }] : [];
  });

  const points = entries.flatMap((entry) =>
    entry.skipped
      ? []
      : [{ date: entry.date, value: entry.result.value, revision: entry.result.protocolRevision }],
  );

  const status = goal?.status;

  const until = status?.kind === "retired" ? status.date : (goal?.targetDate ?? addDays(today, 28));

  return {
    alt,
    points,
    skips: entries.filter((entry) => entry.skipped).map((entry) => ({ date: entry.date })),
    target: goal
      ? {
          value: goal.target,
          from: points[0]?.date ?? goal.setOn,
          until,
          label:
            status?.kind === "retired" && status.reason === "reached"
              ? `target ${formatValue(goal.target)} reached`
              : `target ${formatValue(goal.target)}`,
        }
      : null,
  };
}

/** The most recent non-voided goal of a track, for drawing earlier variants. */
function lastGoal(projection: Projection, trackId: string) {
  return (
    [...projection.goals.values()]
      .filter((goal) => goal.trackId === trackId && goal.status.kind !== "voided")
      .sort((a, b) => (a.setAt < b.setAt ? -1 : 1))
      .at(-1) ?? null
  );
}

/** The chart's width in its own units, close to its drawn width so labels stay legible. */
const chartWidth = () => Math.round(Math.min(340, Math.max(240, window.innerWidth - 64)));

/** Per-criterion scores of a rubric goal on its most recent counted test days. */
function rubricHistory(projection: Projection, trackId: string, columns = 4) {
  return countedTestDays(projection)
    .flatMap((day) => {
      const cell = cellFor(projection, day, trackId);

      return cell.kind === "result" && cell.result.rubricScores
        ? [{ day, scores: cell.result.rubricScores, total: cell.result.value }]
        : [];
    })
    .slice(-columns);
}

export function GoalDetail() {
  const vigla = useContext(ViglaContext);
  const params = useParams<{ trackId: string }>();
  const [editing, setEditing] = createSignal<string | null>(null);
  const [correcting, setCorrecting] = createSignal<Result | null>(null);
  const trackId = () => params.trackId ?? "";
  const track = () => vigla.projection().tracks.get(trackId());
  const name = () => trackName(vigla.projection(), trackId());
  const unit = () => track()?.unit ?? "";
  const date = (value: string) => dateText(value, vigla.today());

  const goal = createMemo(
    () =>
      [...vigla.projection().goals.values()].find(
        (entry) => entry.trackId === trackId() && entry.status.kind === "active",
      ) ?? null,
  );

  // A retired goal keeps its headline, baseline and change.
  const summary = createMemo(() =>
    trackSummary(vigla.projection(), trackId(), goal() ?? lastGoal(vigla.projection(), trackId())),
  );

  const entries = createMemo(() => {
    const projection = vigla.projection();
    const { counted, weeks } = schedule(projection, vigla.today());

    const days = testDayHistory(projection).flatMap((day): Row[] => {
      const entry = day.entries.get(trackId());

      if (!entry) return [];
      const standing = testDayStanding(day, counted);

      if (entry.kind === "skipped")
        return [{ kind: "day", day, result: null, reason: entry.reason, standing }];
      const result = projection.results.get(entry.resultId);

      return result && !result.voided ? [{ kind: "day", day, result, reason: null, standing }] : [];
    });

    const first = days[0]?.kind === "day" ? weekStart(days[0].day.date) : null;

    // Missed due weeks since this goal's first test day, in date order with the days.
    const missed = weeks.flatMap((week): Row[] =>
      first && week.state === "missed" && week.week >= first
        ? [{ kind: "missed", week: week.week }]
        : [],
    );

    const sortDate = (row: Row) => (row.kind === "day" ? row.day.date : row.week);

    return [...days, ...missed].sort((a, b) => (sortDate(a) < sortDate(b) ? -1 : 1));
  });

  const family = createMemo(() => {
    const current = track();

    return current
      ? [...vigla.projection().tracks.values()].filter(
          (other) => other.metricId === current.metricId && other.id !== current.id,
        )
      : [];
  });

  const chart = createMemo(() => {
    const current = track();

    if (!current) return null;
    const projection = vigla.projection();

    return chartGeometry(
      {
        today: vigla.today(),
        revisions: current.revisions.slice(1).map((revision) => ({
          date: revision.date,
          label: `protocol ${revision.revision}`,
        })),
        series: [
          ...family()
            .map((other) =>
              trackSeries(
                projection,
                other.id,
                lastGoal(projection, other.id),
                vigla.today(),
                true,
              ),
            )
            .filter((series) => series.points.length),
          trackSeries(projection, current.id, goal(), vigla.today(), false),
        ],
      },
      chartWidth(),
    );
  });

  const retired = createMemo(() =>
    [...vigla.projection().goals.values()].filter(
      (entry) =>
        entry.status.kind === "retired" &&
        (entry.trackId === trackId() || family().some((other) => other.id === entry.trackId)),
    ),
  );

  const exercises = createMemo(() =>
    [...vigla.projection().exercises.values()].flatMap((exercise) => {
      const weight = exercise.contributions.get(trackId());

      return weight && !exercise.archived ? [{ id: exercise.id, name: exercise.name, weight }] : [];
    }),
  );

  const weighted = () =>
    trainingDistribution(vigla.projection(), vigla.today()).rows.find(
      (row) => row.trackId === trackId(),
    )?.weighted ?? 0;

  const rubric = createMemo(() =>
    track()?.kind === "score" && track()?.rubric
      ? rubricHistory(vigla.projection(), trackId())
      : [],
  );

  const revised = () => (track()?.revisions.length ?? 0) > 1;

  return (
    <Screen title={name().name} back="/vigla/" backHistory>
      <Show when={track()} fallback={<p>This goal does not exist on this device.</p>}>
        <section>
          <small>
            {kindLabel[track()!.kind]}
            {track()!.kind === "score" ? ` 0–${(track()!.rubric?.length ?? 0) * 2}` : ""}
            {track()!.variant === "standard" ? "" : ` · variant: ${track()!.variant}`}
            {track()!.archived ? " · archived" : ""}
          </small>
          <div class="row end-align">
            <div class="big num grow">
              {summary()?.latest ? formatValue(summary()!.latest!.value) : "—"}
              <span> {unitText(unit(), summary()?.latest?.value)}</span>
            </div>
            <div class="right change">
              <b>
                <Show when={summary()?.change}>
                  {(change) => (
                    <ChangeText change={change()} today={vigla.today()} unit={unit()} alwaysDate />
                  )}
                </Show>
              </b>
            </div>
          </div>
          <small>
            {summary()?.latest
              ? `Latest result, ${date(summary()!.latest!.date)}`
              : "No results yet"}
            {goal() ? "" : " · no target"}
          </small>
        </section>

        <Show when={chart()}>
          {(geometry) => (
            <article>
              <svg
                class="chart"
                viewBox={`0 0 ${geometry().width} ${geometry().height}`}
                role="img"
                aria-label={`${name().name} results per test day`}
              >
                <For each={geometry().grid}>
                  {(line) => (
                    <>
                      <line
                        class="grid"
                        x1={geometry().left}
                        x2={geometry().width - geometry().right}
                        y1={line.y}
                        y2={line.y}
                      />
                      <text x={geometry().left - 4} y={line.y + 3} text-anchor="end">
                        {line.label}
                      </text>
                    </>
                  )}
                </For>
                <For each={geometry().months}>
                  {(month) => (
                    <text x={month.x} y={geometry().height - 8} text-anchor="start">
                      {month.label}
                    </text>
                  )}
                </For>
                <line
                  class="axis"
                  x1={geometry().left}
                  x2={geometry().width - geometry().right}
                  y1={geometry().axis}
                  y2={geometry().axis}
                />
                <line
                  class="today"
                  x1={geometry().today}
                  x2={geometry().today}
                  y1={geometry().upper - 6}
                  y2={geometry().axis}
                />
                <text x={geometry().today} y={geometry().upper - 8} text-anchor="middle">
                  today
                </text>
                <For each={geometry().revisions}>
                  {(revision) => (
                    <>
                      <line
                        class="rev"
                        x1={revision.x}
                        x2={revision.x}
                        y1={geometry().upper + 8}
                        y2={geometry().axis}
                      />
                      <text x={revision.x + 3} y={geometry().axis - 4}>
                        {revision.label}
                      </text>
                    </>
                  )}
                </For>
                <For each={geometry().series}>
                  {(series) => (
                    <>
                      <Show when={series.target}>
                        {(target) => (
                          <>
                            <line
                              class="tgt"
                              x1={target().x1}
                              x2={target().x2}
                              y1={target().y}
                              y2={target().y}
                            />
                            <text
                              class="lbl"
                              x={target().x2 - 2}
                              y={target().y - 4}
                              text-anchor="end"
                            >
                              {target().label}
                            </text>
                          </>
                        )}
                      </Show>
                      <For each={series.lines}>
                        {(points) => (
                          <polyline class={{ ln: true, alt: series.alt }} points={points} />
                        )}
                      </For>
                      <For each={series.skips}>
                        {(skip) => (
                          <>
                            <path
                              d={`M${skip.x - 4} ${geometry().axis - 12}l8 8M${skip.x + 4} ${geometry().axis - 12}l-8 8`}
                              stroke="currentColor"
                              stroke-width="1.5"
                            />
                            <text x={skip.x} y={geometry().axis - 16} text-anchor="middle">
                              skipped
                            </text>
                          </>
                        )}
                      </For>
                      <For each={series.points}>
                        {(point) => (
                          <>
                            <Show
                              when={series.alt}
                              fallback={<circle class="pt" cx={point.x} cy={point.y} r="4" />}
                            >
                              <rect
                                class="pt alt"
                                x={point.x - 3.5}
                                y={point.y - 3.5}
                                width="7"
                                height="7"
                              />
                            </Show>
                            <text
                              class="lbl"
                              x={point.x}
                              y={point.y + (series.alt ? 14 : -8)}
                              text-anchor="middle"
                            >
                              {point.label}
                            </text>
                          </>
                        )}
                      </For>
                    </>
                  )}
                </For>
              </svg>
              <div class="legend">
                <span>
                  <svg width="18" height="8" aria-hidden="true">
                    <line x1="0" x2="18" y1="4" y2="4" stroke="currentColor" stroke-width="2" />
                    <circle cx="9" cy="4" r="3" fill="currentColor" />
                  </svg>
                  {track()!.variant === "standard" ? "result" : track()!.variant}
                </span>
                <Show when={geometry().series.some((series) => series.alt)}>
                  <span>
                    <svg width="18" height="8" aria-hidden="true">
                      <line
                        x1="0"
                        x2="18"
                        y1="4"
                        y2="4"
                        stroke="currentColor"
                        stroke-dasharray="3 2"
                      />
                      <rect x="6" y="1" width="6" height="6" fill="none" stroke="currentColor" />
                    </svg>
                    other variants
                  </span>
                </Show>
                <span>
                  <svg width="18" height="8" aria-hidden="true">
                    <line
                      x1="0"
                      x2="18"
                      y1="4"
                      y2="4"
                      stroke="currentColor"
                      stroke-dasharray="2 3"
                    />
                  </svg>
                  target
                </span>
                <Show when={geometry().revisions.length}>
                  <span>
                    <svg width="8" height="12" aria-hidden="true">
                      <line
                        x1="4"
                        x2="4"
                        y1="0"
                        y2="12"
                        stroke="currentColor"
                        stroke-dasharray="1 2"
                      />
                    </svg>
                    protocol revision
                  </span>
                </Show>
              </div>
            </article>
          )}
        </Show>

        <dl class="facts">
          <div>
            <dt>Baseline</dt>
            <dd class="num">
              {summary()?.baseline ? formatValue(summary()!.baseline!.value) : "—"}{" "}
              <small>
                {unitText(unit(), summary()?.baseline?.value)}
                {summary()?.baseline ? ` · ${date(summary()!.baseline!.date)}` : ""}
              </small>
            </dd>
          </div>
          <div>
            <dt>Previous</dt>
            <dd class="num">
              {summary()?.previous ? formatValue(summary()!.previous!.result.value) : "—"}{" "}
              <small>
                {unitText(unit(), summary()?.previous?.result.value)}
                {summary()?.previous ? ` · ${date(summary()!.previous!.day.date)}` : ""}
              </small>
            </dd>
          </div>
          <div>
            <dt>Target</dt>
            <dd class="num">
              {goal() ? formatValue(goal()!.target) : "—"}{" "}
              <small>{unitText(unit(), goal()?.target)}</small>
            </dd>
          </div>
          <div>
            <dt>Target date</dt>
            <dd>{goal()?.targetDate ? date(goal()!.targetDate!) : "—"}</dd>
          </div>
        </dl>

        <section>
          <h2 class="sec-h">Results per test day</h2>
          <Show
            when={entries().length}
            fallback={<p class="note">No test results for this goal yet.</p>}
          >
            <table class="results">
              <thead>
                <tr>
                  <th scope="col">Test day</th>
                  <th scope="col" class="r">
                    {unitText(unit())}
                  </th>
                  <Show when={revised()}>
                    <th scope="col" class="r">
                      Protocol
                    </th>
                  </Show>
                  <th scope="col" class="r">
                    <span class="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={entries()}>
                  {(row) =>
                    row.kind === "missed" ? (
                      <tr>
                        <td>Week of {date(row.week)}</td>
                        <td class="r">
                          <small>missed</small>
                        </td>
                        <Show when={revised()}>
                          <td />
                        </Show>
                        <td />
                      </tr>
                    ) : (
                      <DayRow
                        entry={row}
                        today={vigla.today()}
                        revised={revised()}
                        baseline={summary()?.baseline?.id ?? null}
                        onCorrect={setCorrecting}
                      />
                    )
                  }
                </For>
              </tbody>
            </table>
            <small>Tap a date to see that whole test day.</small>
          </Show>
        </section>

        <Show when={rubric().length}>
          <section>
            <h2 class="sec-h">Criteria per test day</h2>
            <table class="rubric-history">
              <thead>
                <tr>
                  <th scope="col">Criterion</th>
                  <For each={rubric()}>
                    {(entry) => (
                      <th scope="col" class="r">
                        {date(entry.day.date)}
                      </th>
                    )}
                  </For>
                </tr>
              </thead>
              <tbody>
                <For each={track()!.rubric ?? []}>
                  {(criterion, index) => (
                    <tr>
                      <th scope="row">{criterion}</th>
                      <For each={rubric()}>
                        {(entry) => <td class="r num">{entry.scores[index()] ?? "–"}</td>}
                      </For>
                    </tr>
                  )}
                </For>
                <tr>
                  <th scope="row">
                    Total <small>of {(track()!.rubric?.length ?? 0) * 2}</small>
                  </th>
                  <For each={rubric()}>
                    {(entry) => (
                      <td class="r num">
                        <b>{formatValue(entry.total)}</b>
                      </td>
                    )}
                  </For>
                </tr>
              </tbody>
            </table>
            <small>Each criterion scores 0 (no), 1 (partly) or 2 (yes).</small>
          </section>
        </Show>

        <Show when={retired().length}>
          <section>
            <h2 class="sec-h">Earlier targets</h2>
            <For each={retired()}>
              {(entry) => (
                <article class="stack">
                  <b>{trackName(vigla.projection(), entry.trackId).name}</b>
                  <small>
                    Target{" "}
                    {valueText(
                      entry.target,
                      vigla.projection().tracks.get(entry.trackId)?.unit ?? "",
                    )}
                    {entry.status.kind === "retired"
                      ? `, ${entry.status.reason} ${date(entry.status.date)}`
                      : ""}
                    {entry.trackId === trackId() ? "" : ". Separate variant, not converted."}
                  </small>
                </article>
              )}
            </For>
          </section>
        </Show>

        <section>
          <h2 class="sec-h">Protocol</h2>
          <details open>
            <summary>{revised() ? `Revision ${track()!.revision}` : "How it is tested"}</summary>
            <div>
              <p>{track()!.protocol}</p>
              <Show when={revised()}>
                <p class="note">
                  {track()!
                    .revisions.map(
                      (revision) => `Revision ${revision.revision} from ${date(revision.date)}`,
                    )
                    .join(" · ")}
                  . The chart line breaks at each revision.
                </p>
              </Show>
            </div>
          </details>
        </section>

        <section>
          <h2 class="sec-h">Linked exercises</h2>
          <Show
            when={exercises().length}
            fallback={
              <p class="note">
                No exercises pay onto this goal yet.{" "}
                <a href="/vigla/training?view=exercises">Link them in Training › Exercises</a>.
              </p>
            }
          >
            <div class="chips">
              <For each={exercises()}>
                {(exercise) => (
                  <a
                    class={{ chip: true, sec: exercise.weight === "secondary" }}
                    href={`/vigla/training?view=exercises&exercise=${encodeURIComponent(exercise.id)}`}
                  >
                    {exercise.name} · {weightLabel(exercise.weight)}
                  </a>
                )}
              </For>
            </div>
          </Show>
          <p class="note">
            {formatValue(weighted())} {weighted() === 1 ? "set" : "sets"} in the last 28 days.
          </p>
        </section>
        <Show when={!track()!.archived}>
          <button type="button" class="ghost" onClick={() => setEditing(trackId())}>
            {goal() ? "Edit target" : "Set target"}
          </button>
        </Show>
      </Show>
      <GoalSheet trackId={editing()} onClose={() => setEditing(null)} />
      <CorrectSheet result={correcting()} onClose={() => setCorrecting(null)} />
    </Screen>
  );
}

function DayRow(props: {
  entry: Extract<Row, { kind: "day" }>;
  today: string;
  revised: boolean;
  baseline: string | null;
  onCorrect: (result: Result) => void;
}) {
  const day = () => dateText(props.entry.day.date, props.today);

  return (
    <tr>
      <td>
        <a href={`/vigla/test?day=${encodeURIComponent(props.entry.day.id)}`}>{day()}</a>
        <Show when={props.entry.result && props.baseline === props.entry.result.id}>
          {" "}
          <small>baseline</small>
        </Show>
        <Show when={props.entry.standing === "extra"}>
          <br />
          <small>extra test day, not counted</small>
        </Show>
        <Show when={props.entry.standing === "in-progress"}>
          <br />
          <small>test day in progress, not counted yet</small>
        </Show>
      </td>
      <td class="r num">
        <b>{props.entry.result ? formatValue(props.entry.result.value) : "—"}</b>
        <Show when={props.entry.result && props.entry.result.history.length > 1}>
          <br />
          <small>edited</small>
        </Show>
        <Show when={props.entry.reason}>
          <br />
          <small>skipped: {props.entry.reason}</small>
        </Show>
      </td>
      <Show when={props.revised}>
        <td class="r">{props.entry.result ? props.entry.result.protocolRevision : ""}</td>
      </Show>
      <td class="r act">
        <Show when={props.entry.result}>
          {(result) => (
            <button
              type="button"
              class="plain compact"
              aria-label={`Correct ${day()} result`}
              onClick={() => props.onCorrect(result())}
            >
              Correct
            </button>
          )}
        </Show>
      </td>
    </tr>
  );
}
