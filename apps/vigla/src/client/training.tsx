import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import {
  addDays,
  filterExercises,
  localDate,
  minutesBetween,
  openSession,
  requirementText,
  schedule,
  sessionEnd,
  testDayHistory,
  testDayStanding,
  testDayStart,
  trackName,
  trainingDistribution,
  type Projection,
  type Session,
  type TestDay,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import {
  clockTime,
  dateText,
  dayOfMonth,
  formatValue,
  monthDay,
  monthShort,
  weekday,
  weekOf,
  weightLabel,
} from "./format.ts";
import { TodayEquipment } from "./equipment.tsx";
import { effortText } from "./effort.ts";
import { SessionCard } from "./session-card.tsx";
import { ExerciseSheet } from "./exercise-sheet.tsx";
import { createSaveAction } from "./save-action.ts";
import { exerciseArchiveEvents } from "./exercise-events.ts";
import { sessionDetail, sessionPage, trainedSessions } from "./session-list.ts";

type View = "sessions" | "exercises" | "distribution";

const views: readonly { view: View; label: string }[] = [
  { view: "sessions", label: "Sessions" },
  { view: "exercises", label: "Exercises" },
  { view: "distribution", label: "Distribution" },
];

/** Test days listed before "Show all test days". */
const recentTestDays = 5;

function amountText(set: TrainingSet) {
  return set.amount.kind === "reps"
    ? formatValue(set.amount.reps)
    : `${formatValue(set.amount.seconds)} s`;
}

/** Consecutive sets of one exercise collapse into "3 × 15" or "15, 12, 10". */
function groups(projection: Projection, session: Session) {
  const sets = session.setIds.flatMap((id) => {
    const set = projection.sets.get(id);

    return set && !set.voided ? [set] : [];
  });

  const result: { exercise: string; sets: TrainingSet[] }[] = [];

  for (const set of sets) {
    const last = result.at(-1);

    if (last && last.sets[0]!.exerciseId === set.exerciseId) last.sets.push(set);
    else
      result.push({
        exercise: projection.exercises.get(set.exerciseId)?.name ?? "Unknown exercise",
        sets: [set],
      });
  }

  const loadText = (load: number) => `${load < 0 ? "−" : "+"}${formatValue(Math.abs(load))} kg`;

  return result.map((group) => {
    const amounts = group.sets.map(amountText);
    const loads = new Set(group.sets.map((set) => set.loadKg));
    const rpe = Math.max(0, ...group.sets.map((set) => set.rpe ?? 0));
    const shared = loads.size === 1 ? group.sets[0]!.loadKg : undefined;

    // One load for the group follows the amounts; different loads stay with their set.
    const amount =
      shared !== undefined
        ? (new Set(amounts).size === 1 && amounts.length > 1
            ? `${amounts.length} × ${amounts[0]}`
            : amounts.join(", ")) + (shared === null ? "" : ` · ${loadText(shared)}`)
        : group.sets
            .map((set, index) =>
              set.loadKg === null ? amounts[index]! : `${amounts[index]} (${loadText(set.loadKg)})`,
            )
            .join(", ");

    return {
      exercise: group.exercise,
      amount,
      rpe: rpe || null,
      unit: group.sets[0]!.amount.kind,
      notes: group.sets.flatMap((set) => (set.note ? [set.note] : [])),
      edited: group.sets.some((set) => set.edited),
    };
  });
}

/** A session never finished counts until its last set. */
function minutes(projection: Projection, session: Session) {
  return minutesBetween(session.startedAt, sessionEnd(projection, session));
}

/** "4 recorded, 1 skipped". */
function testDayText(day: TestDay) {
  const entries = [...day.entries.values()];
  const skipped = entries.filter((entry) => entry.kind === "skipped").length;

  return `${entries.length - skipped} recorded${skipped ? `, ${skipped} skipped` : ""}`;
}

const testDayLink = (day: TestDay) =>
  day.completed ? `/vigla/test?day=${encodeURIComponent(day.id)}` : "/vigla/test";

export function Training() {
  const vigla = useContext(ViglaContext);
  const [search, setSearch] = useSearchParams<{ view?: string; exercise?: string }>();
  const [selected, setSelected] = createSignal<string | null>(null);
  const [pages, setPages] = createSignal(1);
  const [weekOffset, setWeekOffset] = createSignal(0);
  const [allTestDays, setAllTestDays] = createSignal(false);

  const view = (): View =>
    search.view === "distribution" || search.view === "exercises" ? search.view : "sessions";

  const week = createMemo(() => weekOf(addDays(vigla.today(), weekOffset() * 7)));

  const sessions = createMemo(() => trainedSessions(vigla.projection()));
  const page = createMemo(() => sessionPage(sessions(), pages()));

  const testDays = createMemo(() => [...testDayHistory(vigla.projection())].reverse());
  const counted = createMemo(() => schedule(vigla.projection(), vigla.today()).counted);
  const testDates = createMemo(() => new Set(testDays().map((day) => day.date)));

  const shown = createMemo(() => {
    const day = selected();

    return day
      ? sessions().filter((session) => localDate(session.startedAt) === day)
      : page().shown;
  });

  const selectedTestDays = createMemo(() => testDays().filter((day) => day.date === selected()));

  const distribution = createMemo(() => trainingDistribution(vigla.projection(), vigla.today()));
  const maxWeighted = () => Math.max(1, ...distribution().rows.map((row) => row.weighted));
  const dueToday = () => testDayStart(vigla.projection(), vigla.today()).ok;
  const running = createMemo(() => openSession(vigla.projection(), vigla.now()));
  const goalLink = (trackId: string) => `/vigla/goal/${encodeURIComponent(trackId)}`;

  const standingText = (day: TestDay) => {
    const standing = testDayStanding(day, counted());

    return standing === "counted"
      ? ""
      : standing === "extra"
        ? " · extra, not counted"
        : " · in progress";
  };

  return (
    <Screen>
      <SessionCard />
      <div class="seg" role="group" aria-label="Training view">
        <For each={views}>
          {(entry) => (
            <button
              type="button"
              aria-pressed={view() === entry.view ? "true" : "false"}
              onClick={() =>
                setSearch({
                  view: entry.view === "sessions" ? undefined : entry.view,
                  exercise: undefined,
                })
              }
            >
              {entry.label}
            </button>
          )}
        </For>
      </div>
      <Show when={view() === "exercises"}>
        <TodayEquipment />
        <ExerciseList
          open={search.exercise ?? null}
          onOpen={(id) => setSearch({ exercise: id })}
          onClose={() => setSearch({ exercise: undefined })}
        />
      </Show>
      <Show
        when={view() === "sessions"}
        fallback={
          <Show when={view() === "distribution"}>
            <section>
              <h2 class="sec-h">
                Sets per goal · {monthDay(distribution().from)} – {monthDay(distribution().to)}
              </h2>
              <small>
                A set counts 1 for each goal its exercise pays fully onto and 0.5 for a goal it pays
                half onto.
              </small>
            </section>
            <div class="bars">
              <For
                each={distribution().rows}
                fallback={<p class="note">Set targets to see the distribution.</p>}
              >
                {(row) => (
                  <div class="bar">
                    <div class="hd">
                      <a href={goalLink(row.trackId)}>
                        {trackName(vigla.projection(), row.trackId).name}
                      </a>
                      <span>
                        <b>{formatValue(row.weighted)}</b>
                        <Show when={row.half}>
                          <small>
                            {" "}
                            ({row.full} full + {row.half} half)
                          </small>
                        </Show>
                      </span>
                    </div>
                    <div class="track" aria-hidden="true">
                      <div
                        class="fill"
                        style={{ width: `${(row.weighted / maxWeighted()) * 100}%` }}
                      />
                    </div>
                    <div class="ex">
                      {row.exercises.length
                        ? row.exercises
                            .map(
                              (exercise) =>
                                `${exercise.name} (${exercise.sets} ${exercise.sets === 1 ? "set" : "sets"}${exercise.weight === "secondary" ? ", half" : ""})`,
                            )
                            .join(", ")
                        : "No sets in these 28 days"}
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        }
      >
        <section>
          <div class="row">
            <h2 class="sec-h grow">
              {weekOffset() === 0 ? "This week" : "Week"} · {monthDay(week()[0]!)} –{" "}
              {monthDay(week()[6]!)}
            </h2>
            <Show when={selected()}>
              <button type="button" class="plain compact" onClick={() => setSelected(null)}>
                Show all
              </button>
            </Show>
          </div>
          <div class="row week-nav">
            <button
              type="button"
              class="ghost compact"
              onClick={() => {
                setSelected(null);
                setWeekOffset(weekOffset() - 1);
              }}
            >
              ‹ Previous week
            </button>
            <Show when={weekOffset() < 0}>
              <button
                type="button"
                class="ghost compact"
                onClick={() => {
                  setSelected(null);
                  setWeekOffset(weekOffset() + 1);
                }}
              >
                Next week ›
              </button>
            </Show>
          </div>
          <div class="week" role="group" aria-label="Days">
            <For each={week()}>
              {(date) => (
                <button
                  type="button"
                  aria-pressed={selected() === date ? "true" : "false"}
                  onClick={() => setSelected(selected() === date ? null : date)}
                >
                  <small>{weekday(date)}</small>
                  <span class="visually-hidden"> {monthShort(date)} </span>
                  {dayOfMonth(date)}
                  <i
                    class={{
                      t: testDates().has(date),
                      n:
                        !testDates().has(date) &&
                        !sessions().some((session) => localDate(session.startedAt) === date),
                    }}
                  />
                  <span class="visually-hidden">
                    {testDates().has(date)
                      ? ", test day"
                      : sessions().some((session) => localDate(session.startedAt) === date)
                        ? ", training"
                        : ""}
                  </span>
                </button>
              )}
            </For>
          </div>
          <small>● training session · □ test day</small>
        </section>
        <For each={selectedTestDays()}>
          {(day) => (
            <article class="due">
              <span class="kicker">
                {dateText(day.date, vigla.today())} · test day{standingText(day)}
              </span>
              <p class="note">{testDayText(day)}.</p>
              <a role="button" class="ghost" href={testDayLink(day)}>
                {day.completed ? "Show test day" : "Continue test day"}
              </a>
            </article>
          )}
        </For>
        <Show when={selected() === vigla.today() && !testDates().has(vigla.today()) && dueToday()}>
          <article class="due">
            <span class="kicker">{monthDay(vigla.today())} · test day due</span>
            <a role="button" href="/vigla/">
              Go to Today
            </a>
          </article>
        </Show>
        <section>
          <h2 class="sec-h">{selected() ? "Selected day" : "Recent sessions"}</h2>
          <For
            each={shown()}
            fallback={
              <p class="note">
                {selected() ? `No session on ${monthDay(selected()!)}.` : "No training logged yet."}
              </p>
            }
          >
            {(session) => (
              <article class="sess">
                <div class="row">
                  <h3 class="grow">
                    <a href={`/vigla/training/session/${encodeURIComponent(session.id)}`}>
                      {weekday(localDate(session.startedAt))},{" "}
                      {dateText(localDate(session.startedAt), vigla.today())}
                      <span class="visually-hidden">
                        {(() => {
                          const detail = sessionDetail(session, sessions(), clockTime);

                          return detail ? `, ${detail}` : "";
                        })()}
                        , show sets
                      </span>
                    </a>
                  </h3>
                  <small>
                    {running()?.session.id === session.id && !running()!.stale
                      ? "running"
                      : `${minutes(vigla.projection(), session)} min`}
                  </small>
                </div>
                <ul>
                  <For each={groups(vigla.projection(), session)}>
                    {(group) => (
                      <li>
                        <span>
                          {group.exercise}
                          <For each={group.notes}>{(note) => <em>“{note}”</em>}</For>
                        </span>
                        <span class="num right">
                          {group.amount}
                          <Show when={group.rpe}>
                            {(rpe) => <em>{effortText(group.unit, rpe())}</em>}
                          </Show>
                          <Show when={group.edited}>
                            <em>edited</em>
                          </Show>
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </article>
            )}
          </For>
          <Show when={!selected() && page().older}>
            <button type="button" class="ghost" onClick={() => setPages(pages() + 1)}>
              Show older sessions ({page().older})
            </button>
          </Show>
        </section>
        <Show when={testDays().length}>
          <section>
            <h2 class="sec-h">Test days</h2>
            <article class="list">
              <For each={allTestDays() ? testDays() : testDays().slice(0, recentTestDays)}>
                {(day) => (
                  <a class="ex-row" href={testDayLink(day)}>
                    <b>
                      {weekday(day.date)}, {dateText(day.date, vigla.today())}
                    </b>
                    <span class="meta">
                      {testDayText(day)}
                      {standingText(day)}
                    </span>
                  </a>
                )}
              </For>
            </article>
            <Show when={!allTestDays() && testDays().length > recentTestDays}>
              <button type="button" class="ghost" onClick={() => setAllTestDays(true)}>
                Show all test days ({testDays().length})
              </button>
            </Show>
          </section>
        </Show>
      </Show>
    </Screen>
  );
}

/**
 * Exercises that today's equipment allows, with the goals they pay onto. A row opens
 * the exercise editor; archived exercises are listed below with Restore.
 */
function ExerciseList(props: {
  open: string | null;
  onOpen: (exerciseId: string) => void;
  onClose: () => void;
}) {
  const vigla = useContext(ViglaContext);
  const filter = createMemo(() => filterExercises(vigla.projection(), vigla.today()));
  const [adding, setAdding] = createSignal<string | null>(null);

  const archived = createMemo(() =>
    [...vigla.projection().exercises.values()]
      .filter((exercise) => exercise.archived)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  const restore = createSaveAction<string>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (name) => vigla.toast(`${name} restored`),
  });

  return (
    <>
      <section>
        <h2 class="sec-h">
          {filter().active ? `Exercises for today (${filter().shown.length})` : "All exercises"}
        </h2>
        <Show
          when={filter().shown.length}
          fallback={
            <p class="note">
              {filter().active
                ? "No exercise fits today's equipment. Select more or clear the filter."
                : "No exercises yet."}
            </p>
          }
        >
          <small>Tap an exercise to edit it.</small>
          <article class="list">
            <For each={filter().shown}>
              {(exercise) => (
                <button type="button" class="ex-row" onClick={() => props.onOpen(exercise.id)}>
                  <b>{exercise.name}</b>
                  <span class="meta">Needs: {requirementText(exercise.equipment)}</span>
                  <span class="chips">
                    <For each={[...exercise.contributions]}>
                      {([trackId, weight]) => (
                        <span class={{ chip: true, sec: weight === "secondary" }}>
                          {trackName(vigla.projection(), trackId).short} · {weightLabel(weight)}
                        </span>
                      )}
                    </For>
                  </span>
                </button>
              )}
            </For>
          </article>
        </Show>
        <button type="button" class="ghost" onClick={() => setAdding(crypto.randomUUID())}>
          + Add exercise
        </button>
      </section>
      <Show when={archived().length}>
        <section>
          <h2 class="sec-h">Archived exercises</h2>
          <article class="list">
            <For each={archived()}>
              {(exercise) => (
                <div class="goal-row archived">
                  <span />
                  <span>{exercise.name}</span>
                  <button
                    type="button"
                    class="ghost compact"
                    aria-label={`Restore ${exercise.name}`}
                    disabled={restore.busy()}
                    onClick={() =>
                      restore.submit(exercise.name, () =>
                        exerciseArchiveEvents(vigla.projection(), exercise.id, false),
                      )
                    }
                  >
                    Restore
                  </button>
                </div>
              )}
            </For>
          </article>
        </section>
      </Show>
      <ExerciseSheet
        exerciseId={adding() ?? props.open}
        onClose={() => {
          setAdding(null);
          props.onClose();
        }}
      />
    </>
  );
}
