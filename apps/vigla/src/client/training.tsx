import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import {
  filterExercises,
  localDate,
  minutesBetween,
  openSession,
  sessionEnd,
  requirementText,
  testDayStart,
  trackName,
  trainingDistribution,
  type Projection,
  type Session,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import {
  clockTime,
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
import { SessionCard } from "./session.tsx";
import { sessionPage, trainedSessions } from "./session-list.ts";

type View = "sessions" | "exercises" | "distribution";

const views: readonly { view: View; label: string }[] = [
  { view: "sessions", label: "Sessions" },
  { view: "exercises", label: "Exercises" },
  { view: "distribution", label: "Distribution" },
];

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

export function Training() {
  const vigla = useContext(ViglaContext);
  const [search, setSearch] = useSearchParams<{ view?: string }>();
  const [selected, setSelected] = createSignal<string | null>(null);
  const [pages, setPages] = createSignal(1);

  const view = (): View =>
    search.view === "distribution" || search.view === "exercises" ? search.view : "sessions";

  const week = createMemo(() => weekOf(vigla.today()));

  const sessions = createMemo(() => trainedSessions(vigla.projection()));
  const page = createMemo(() => sessionPage(sessions(), pages()));

  const testDates = createMemo(
    () => new Set([...vigla.projection().testDays.values()].map((day) => day.date)),
  );

  const shown = createMemo(() => {
    const day = selected();

    return day
      ? sessions().filter((session) => localDate(session.startedAt) === day)
      : page().shown;
  });

  const distribution = createMemo(() => trainingDistribution(vigla.projection(), vigla.today()));
  const maxWeighted = () => Math.max(1, ...distribution().rows.map((row) => row.weighted));
  const dueToday = () => testDayStart(vigla.projection(), vigla.today()).ok;
  const running = createMemo(() => openSession(vigla.projection(), vigla.now()));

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
                setSearch({ view: entry.view === "sessions" ? undefined : entry.view })
              }
            >
              {entry.label}
            </button>
          )}
        </For>
      </div>
      <Show when={view() === "exercises"}>
        <TodayEquipment />
        <ExerciseList />
      </Show>
      <Show
        when={view() === "sessions"}
        fallback={
          <Show when={view() === "distribution"}>
            <section>
              <h2 class="sec-h">
                Sets per goal · {monthDay(distribution().from)} – {monthDay(distribution().to)}
              </h2>
              <p class="note">Weighted sets: full 1, half 0.5.</p>
            </section>
            <div class="bars">
              <For
                each={distribution().rows}
                fallback={<p class="note">Set goals to see the distribution.</p>}
              >
                {(row) => (
                  <div class="bar">
                    <div class="hd">
                      <span>{trackName(vigla.projection(), row.trackId).name}</span>
                      <b>{formatValue(row.weighted)}</b>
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
                                exercise.name + (exercise.weight === "secondary" ? " (½)" : ""),
                            )
                            .join(", ")
                        : "No linked exercises"}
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
              This week · {monthDay(week()[0]!)} – {monthDay(week()[6]!)}
            </h2>
            <Show when={selected()}>
              <button type="button" class="plain compact" onClick={() => setSelected(null)}>
                Show all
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
        <Show when={selected() && testDates().has(selected()!)}>
          <article class="due">
            <span class="kicker">{monthDay(selected()!)} · test day</span>
            <p class="note">Results are on the goal pages.</p>
          </article>
        </Show>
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
                      {monthDay(localDate(session.startedAt))}
                      <span class="visually-hidden">
                        , {clockTime(session.startedAt)}, show sets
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
      </Show>
    </Screen>
  );
}

/** Exercises that today's equipment allows, with the goals they pay onto. */
function ExerciseList() {
  const vigla = useContext(ViglaContext);
  const filter = createMemo(() => filterExercises(vigla.projection(), vigla.today()));

  return (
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
              : "No exercises yet. Add them in Manage."}
          </p>
        }
      >
        <article class="list">
          <For each={filter().shown}>
            {(exercise) => (
              <div class="ex-row">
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
              </div>
            )}
          </For>
        </article>
      </Show>
    </section>
  );
}
