import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import {
  activeGoals,
  addDays,
  daysBetween,
  goalTable,
  openTestDay,
  schedule,
  trackName,
  trainingDistribution,
  type Cell,
  type TestDay,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { createSaveAction } from "./save-action.ts";
import { SessionCard } from "./session-card.tsx";
import { testDayDiscardEvents, testDayStartEvents } from "./test-day-events.ts";
import { draftStorage } from "./drafts.ts";
import { ChangeText } from "./change.tsx";
import { dateText, formatValue, longDay, monthDay, monthShort, unitText, weeks } from "./format.ts";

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

const testsText = (count: number) => `${count} ${count === 1 ? "test" : "tests"}`;

/**
 * Discard an unfinished test day after asking: it frees the week, and its results
 * count for nothing. Shared by Today and the test-day summary.
 */
export function DiscardTestDay(props: { day: TestDay; onDone?: () => void }) {
  const vigla = useContext(ViglaContext);
  const [asking, setAsking] = createSignal(false);

  // Read now: once stored, the day disappears and this component with it.
  const onDone = props.onDone;

  function discarded() {
    // Unsaved attempts belong to the discarded day.
    draftStorage(vigla.user.id, "test-day").write(null);
    vigla.toast("Test day discarded");
    onDone?.();
  }

  const action = createSaveAction<"discard">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: discarded,
    // The stored discard removes the day's screen before the save completes.
    onStoredAfterCleanup: discarded,
  });

  const recorded = () =>
    [...props.day.entries.values()].filter((entry) => entry.kind === "result").length;

  return (
    <Show
      when={asking()}
      fallback={
        <button type="button" class="ghost" onClick={() => setAsking(true)}>
          Discard test day…
        </button>
      }
    >
      <div class="stack confirm">
        <p>
          Discard this test day?{" "}
          {recorded()
            ? `Its ${recorded()} recorded ${recorded() === 1 ? "result is" : "results are"} dropped and count for nothing. `
            : ""}
          The test week is free for a new test day. This cannot be undone.
        </p>
        <Show when={action.error()}>
          <p role="alert">{action.error()}</p>
        </Show>
        <div class="row">
          <button
            type="button"
            class="grow"
            disabled={action.busy()}
            onClick={() =>
              action.submit("discard", () => testDayDiscardEvents(vigla.projection(), props.day.id))
            }
          >
            Discard test day
          </button>
          <button type="button" class="ghost grow" onClick={() => setAsking(false)}>
            Keep
          </button>
        </div>
      </div>
    </Show>
  );
}

export function Today() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const goals = createMemo(() => activeGoals(vigla.projection()));
  const table = createMemo(() => goalTable(vigla.projection()));
  const open = createMemo(() => openTestDay(vigla.projection()));
  const due = createMemo(() => schedule(vigla.projection(), vigla.today()));
  const distribution = createMemo(() => trainingDistribution(vigla.projection(), vigla.today()));
  const maxWeighted = () => Math.max(1, ...distribution().rows.map((row) => row.weighted));
  const [confirmStart, setConfirmStart] = createSignal(false);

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

  const goalLink = (trackId: string) => `/vigla/goal/${encodeURIComponent(trackId)}`;

  return (
    <Screen>
      {/* An unfinished test day comes first, also when no goal has a target any more. */}
      <Show
        when={open()}
        fallback={
          <Show
            when={goals().length}
            fallback={
              <article class="due">
                <span class="kicker">Getting started</span>
                <h2>Set your targets</h2>
                <p class="note">
                  Each test day covers every goal with a target, in a fixed order. Pick a target for
                  each goal you want to follow; you can change it after your first test day.
                </p>
                <a role="button" href="/vigla/manage">
                  Set targets
                </a>
              </article>
            }
          >
            <Show
              when={next()}
              fallback={
                <article class="due">
                  <span class="kicker">{dueLabel()}</span>
                  <h2>{longDay(vigla.today())}</h2>
                  <p class="note">
                    {testsText(goals().length)}.
                    {due().lastTestDate
                      ? ` Last test day ${dateText(due().lastTestDate!, vigla.today())} (${daysBetween(due().lastTestDate!, vigla.today())} days ago).`
                      : " This first test day is your baseline."}
                  </p>
                  <Show when={starting.error()}>
                    <p role="alert">{starting.error()}</p>
                  </Show>
                  <Show
                    when={confirmStart()}
                    fallback={
                      <button type="button" onClick={() => setConfirmStart(true)}>
                        Start test day…
                      </button>
                    }
                  >
                    <div class="stack confirm">
                      <p>
                        Start the test day now? It runs {testsText(goals().length)} in a fixed
                        order; start when you can do them all today.
                      </p>
                      <div class="row">
                        <button
                          type="button"
                          class="grow"
                          disabled={starting.busy()}
                          onClick={start}
                        >
                          Start now
                        </button>
                        <button
                          type="button"
                          class="ghost grow"
                          onClick={() => setConfirmStart(false)}
                        >
                          Not yet
                        </button>
                      </div>
                    </div>
                  </Show>
                </article>
              }
            >
              {(upcoming) => (
                <article class="due done">
                  <span class="kicker">
                    {due().lastTestDate
                      ? `Test day · last on ${dateText(due().lastTestDate!, vigla.today())}`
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
          </Show>
        }
      >
        {(day) => (
          <article class="due">
            <span class="kicker">Test day · in progress</span>
            <h2>{longDay(day().date)}</h2>
            <p class="note">
              {day().entries.size} of {testsText(day().plannedTrackIds.length)} recorded or skipped.
            </p>
            <a role="button" href="/vigla/test">
              Continue test day
            </a>
            <DiscardTestDay day={day()} />
          </article>
        )}
      </Show>

      {/* One card that stays mounted, so a start completes and opens the session. */}
      <section>
        <h2 class="sec-h">Training</h2>
        <SessionCard />
      </section>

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
                    <abbr title="Change since the last result">Chg</abbr>
                  </th>
                  <th scope="col" class="r">
                    <abbr title="Target">Tgt</abbr>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={table().rows}>
                  {(row) => (
                    <tr onClick={() => navigate(goalLink(row.track.id))}>
                      <td class="nm">
                        <a href={goalLink(row.track.id)}>{row.short}</a>
                        <small>
                          {unitText(row.track.unit)}
                          {row.goal?.targetDate
                            ? ` · ${dateText(row.goal.targetDate, vigla.today())}`
                            : ""}
                        </small>
                      </td>
                      <For each={row.cells}>
                        {(cell, index) => (
                          <td class={{ r: true, now: index() === row.cells.length - 1 }}>
                            <CellValue cell={cell} />
                          </td>
                        )}
                      </For>
                      <td class="r">
                        <ChangeText change={row.change} today={vigla.today()} />
                      </td>
                      <td class="r">{row.goal ? formatValue(row.goal.target) : "–"}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </article>
          <p class="note">
            Completed test days only. Chg: change since the last result (↑ up, ↓ down, → unchanged),
            dated when that result is older than the previous test day. {skipNotes().join(" ")}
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
                  <a href={goalLink(row.trackId)}>
                    {trackName(vigla.projection(), row.trackId).short}
                  </a>
                  <div class="tr" aria-hidden="true">
                    <i style={{ width: `${(row.weighted / maxWeighted()) * 100}%` }} />
                  </div>
                  <b>{formatValue(row.weighted)}</b>
                </div>
              )}
            </For>
            <small>Sets per goal: a set that pays half onto a goal counts 0.5.</small>
          </article>
        </section>
      </Show>
    </Screen>
  );
}
