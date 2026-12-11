import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import {
  activeGoals,
  addDays,
  daysBetween,
  goalTable,
  openSession,
  openTestDay,
  schedule,
  trackName,
  trainingDistribution,
  type Cell,
  type Change,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen, SyncSheet } from "./chrome.tsx";
import { createSaveAction } from "./save-action.ts";
import { SessionCard } from "./session.tsx";
import { isFinallyRejected } from "./event-store.ts";
import { testDayStartEvents } from "./forms.ts";
import {
  changes,
  formatValue,
  longDay,
  monthDay,
  monthShort,
  relativeTime,
  signed,
  weeks,
} from "./format.ts";

function CellValue(props: { cell: Cell }) {
  return (
    <Show
      when={props.cell.kind === "result" ? props.cell.result : null}
      fallback={<span class="skip">{props.cell.kind === "skipped" ? "skip" : "–"}</span>}
    >
      {(result) => formatValue(result().value)}
    </Show>
  );
}

function changeText(change: Change) {
  switch (change.kind) {
    case "delta":
      return signed(change.value);
    case "previous-skipped":
    case "latest-skipped":
      return "n/a";
    case "first":
    case "none":
      return "–";
  }
}

export function Today() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const [syncOpen, setSyncOpen] = createSignal(false);
  const goals = createMemo(() => activeGoals(vigla.projection()));
  const table = createMemo(() => goalTable(vigla.projection()));
  const open = createMemo(() => openTestDay(vigla.projection()));
  const due = createMemo(() => schedule(vigla.projection(), vigla.today()));
  const distribution = createMemo(() => trainingDistribution(vigla.projection(), vigla.today()));
  const running = createMemo(() => openSession(vigla.projection(), vigla.now()));
  const maxWeighted = () => Math.max(1, ...distribution().rows.map((row) => row.weighted));
  const refused = createMemo(() => vigla.records().filter(isFinallyRejected).length);

  const headers = createMemo(() => {
    const labels = table().days.map((day) => monthShort(day.date));

    return table().days.map((day, index) =>
      labels.indexOf(labels[index]!) === labels.lastIndexOf(labels[index]!)
        ? labels[index]!
        : monthDay(day.date),
    );
  });

  const skipNotes = createMemo(() =>
    table().rows.flatMap((row) =>
      row.entries.flatMap((entry) =>
        entry.cell.kind === "skipped" && table().days.includes(entry.day)
          ? [`${row.short} skipped ${monthDay(entry.day.date)} (${entry.cell.reason}).`]
          : [],
      ),
    ),
  );

  const starting = createSaveAction<"start">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: () => navigate("/vigla/test"),
  });

  function start() {
    // Checked against the projection at tap time, not only by hiding the button.
    starting.submit("start", () =>
      testDayStartEvents(vigla.projection(), vigla.today(), crypto.randomUUID()),
    );
  }

  const status = () => due().status;

  const next = () => {
    const value = status();

    return value.kind === "next" ? value : null;
  };

  const dueLabel = () => {
    const value = status();

    return value.kind === "overdue"
      ? `Overdue since week of ${monthDay(value.since)}`
      : "Test week: this week";
  };

  return (
    <Screen>
      {/* A running session comes first; otherwise starting one follows the test status. */}
      <Show when={running()}>
        <SessionCard />
      </Show>
      <Show
        when={goals().length}
        fallback={
          <article class="due">
            <span class="kicker">Getting started</span>
            <h2>Set your goals</h2>
            <p class="note">
              Each test day covers every active goal in a fixed order. Set a target for each track
              you want to follow.
            </p>
            <a role="button" href="/vigla/manage">
              Set goals
            </a>
          </article>
        }
      >
        <Show
          when={open()}
          fallback={
            <Show
              when={next()}
              fallback={
                <article class="due">
                  <span class="kicker">{dueLabel()}</span>
                  <h2>{longDay(vigla.today())}</h2>
                  <p class="note">
                    {goals().length} tests.
                    {due().lastTestDate
                      ? ` Last test day ${monthDay(due().lastTestDate!)} (${daysBetween(due().lastTestDate!, vigla.today())} days ago).`
                      : " This first test day is your baseline."}
                  </p>
                  <Show when={starting.error()}>
                    <p role="alert">{starting.error()}</p>
                  </Show>
                  <button type="button" disabled={starting.busy()} onClick={start}>
                    Start test day
                  </button>
                </article>
              }
            >
              {(upcoming) => (
                <article class="due done">
                  <span class="kicker">
                    {due().lastTestDate
                      ? `Test day · last on ${monthDay(due().lastTestDate!)}`
                      : "Test week"}
                  </span>
                  <h2>
                    Next test week: week of {monthDay(upcoming().week)} (in{" "}
                    {weeks(upcoming().weeksUntil)})
                  </h2>
                  <p class="note">
                    A test week every {weeks(due().everyWeeks)}, Monday to Sunday (
                    {monthDay(upcoming().week)} – {monthDay(addDays(upcoming().week, 6))}).
                  </p>
                </article>
              )}
            </Show>
          }
        >
          {(day) => (
            <article class="due">
              <span class="kicker">Test day · in progress</span>
              <h2>{longDay(day().date)}</h2>
              <p class="note">
                {day().entries.size} of {day().plannedTrackIds.length} tests recorded or skipped.
              </p>
              <a role="button" href="/vigla/test">
                Continue test day
              </a>
            </article>
          )}
        </Show>
      </Show>

      <Show when={!running()}>
        <section>
          <h2 class="sec-h">Training</h2>
          <SessionCard />
        </section>
      </Show>

      <Show when={table().rows.length}>
        <section>
          <h2 class="sec-h">Goals · test order</h2>
          <article class="gt">
            <table>
              <colgroup>
                <col />
                <For each={headers()}>{() => <col class="c" />}</For>
                <col class="d" />
                <col class="c" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Goal</th>
                  <For each={headers()}>
                    {(label) => (
                      <th scope="col" class="r">
                        {label}
                      </th>
                    )}
                  </For>
                  <th scope="col" class="r">
                    <abbr title="Change since the previous test day">Δ</abbr>
                  </th>
                  <th scope="col" class="r">
                    <abbr title="Target">Tgt</abbr>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={table().rows}>
                  {(row) => (
                    <tr onClick={() => navigate(`/vigla/goal/${encodeURIComponent(row.track.id)}`)}>
                      <td class="nm">
                        <a href={`/vigla/goal/${encodeURIComponent(row.track.id)}`}>{row.short}</a>
                        <small>
                          {row.track.unit}
                          {row.goal.targetDate ? ` · ${monthDay(row.goal.targetDate)}` : ""}
                        </small>
                      </td>
                      <For each={row.cells}>
                        {(cell, index) => (
                          <td class={{ r: true, now: index() === row.cells.length - 1 }}>
                            <CellValue cell={cell} />
                          </td>
                        )}
                      </For>
                      <td
                        class={{
                          r: true,
                          neg: row.change.kind === "delta" && row.change.value < 0,
                        }}
                      >
                        <Show
                          when={row.change.kind === "delta"}
                          fallback={<span class="skip">{changeText(row.change)}</span>}
                        >
                          {changeText(row.change)}
                        </Show>
                      </td>
                      <td class="r">{formatValue(row.goal.target)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </article>
          <p class="note">
            Δ: change since the previous test day; dotted underline: decrease.{" "}
            {skipNotes().join(" ")}
          </p>
        </section>
      </Show>

      <Show when={distribution().rows.length}>
        <section>
          <div class="row">
            <h2 class="sec-h grow">Training · last 28 days</h2>
            <a class="plain-link" href="/vigla/training?view=distribution">
              Details ›
            </a>
          </div>
          <article class="stack">
            <For each={distribution().rows}>
              {(row) => (
                <div class="mini">
                  <span>{trackName(vigla.projection(), row.trackId).short}</span>
                  <div class="tr" aria-hidden="true">
                    <i style={{ width: `${(row.weighted / maxWeighted()) * 100}%` }} />
                  </div>
                  <b>{formatValue(row.weighted)}</b>
                </div>
              )}
            </For>
            <small>Weighted sets: full 1, half 0.5.</small>
          </article>
        </section>
      </Show>

      <section>
        <h2 class="sec-h">This device</h2>
        <article class="stack">
          <div class="sync-line">
            <span>
              <Show when={!vigla.online()}>
                <b>Offline.</b>{" "}
              </Show>
              <Show
                when={vigla.pending()}
                fallback={
                  refused()
                    ? `${changes(refused())} refused by the server, not synced`
                    : "All changes synced"
                }
              >
                <b>{changes(vigla.pending())}</b> saved on this device, not yet synced
              </Show>
            </span>
          </div>
          <div class="sync-line">
            <small>Last synced {relativeTime(vigla.sync().lastSyncedAt, vigla.now())}</small>
            <button type="button" class="ghost compact" onClick={() => setSyncOpen(true)}>
              Details
            </button>
          </div>
        </article>
      </section>
      <SyncSheet open={syncOpen()} onClose={() => setSyncOpen(false)} />
    </Screen>
  );
}
