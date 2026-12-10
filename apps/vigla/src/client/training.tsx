import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import {
  filterExercises,
  limits,
  localDate,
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
import { sessionEvents, type SetRow } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import {
  dayOfMonth,
  formatValue,
  monthDay,
  monthShort,
  weekday,
  weekOf,
  weightLabel,
} from "./format.ts";
import { TodayEquipment } from "./equipment.tsx";

type View = "sessions" | "exercises" | "distribution";

const views: readonly { view: View; label: string }[] = [
  { view: "sessions", label: "Sessions" },
  { view: "exercises", label: "Exercises" },
  { view: "distribution", label: "Distribution" },
];

const openSessionHours = 12;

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

  return result.map((group) => {
    const amounts = group.sets.map(amountText);

    const loads = [
      ...new Set(group.sets.flatMap((set) => (set.loadKg === null ? [] : [set.loadKg]))),
    ];

    const rpe = Math.max(0, ...group.sets.map((set) => set.rpe ?? 0));

    return {
      exercise: group.exercise,
      amount:
        new Set(amounts).size === 1 && amounts.length > 1
          ? `${amounts.length} × ${amounts[0]}`
          : amounts.join(", "),
      load: loads
        .map((load) => `${load < 0 ? "−" : "+"}${formatValue(Math.abs(load))} kg`)
        .join(", "),
      rpe: rpe || null,
      notes: group.sets.flatMap((set) => (set.note ? [set.note] : [])),
      edited: group.sets.some((set) => set.edited),
    };
  });
}

function minutes(session: Session) {
  const start = Date.parse(session.startedAt);

  const end = session.finishedAt
    ? Date.parse(session.finishedAt)
    : start + openSessionHours * 3600000;

  return Math.max(0, Math.round((end - start) / 60000));
}

export function Training() {
  const vigla = useContext(ViglaContext);
  const [search, setSearch] = useSearchParams<{ view?: string }>();
  const [selected, setSelected] = createSignal<string | null>(null);

  const view = (): View =>
    search.view === "distribution" || search.view === "exercises" ? search.view : "sessions";

  const week = createMemo(() => weekOf(vigla.today()));

  const sessions = createMemo(() =>
    [...vigla.projection().sessions.values()]
      .filter((session) => session.setIds.some((id) => !vigla.projection().sets.get(id)?.voided))
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)),
  );

  const testDates = createMemo(
    () => new Set([...vigla.projection().testDays.values()].map((day) => day.date)),
  );

  const shown = createMemo(() => {
    const day = selected();

    return day
      ? sessions().filter((session) => localDate(session.startedAt) === day)
      : sessions().slice(0, 12);
  });

  const distribution = createMemo(() => trainingDistribution(vigla.projection(), vigla.today()));
  const maxWeighted = () => Math.max(1, ...distribution().rows.map((row) => row.weighted));
  const dueToday = () => testDayStart(vigla.projection(), vigla.today()).ok;

  return (
    <Screen>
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
        <a role="button" href="/vigla/training/log">
          + Log session
        </a>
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
                    {weekday(localDate(session.startedAt))},{" "}
                    {monthDay(localDate(session.startedAt))}
                  </h3>
                  <small>{minutes(session)} min</small>
                </div>
                <ul>
                  <For each={groups(vigla.projection(), session)}>
                    {(group) => (
                      <li>
                        <span>
                          {group.exercise}
                          <For each={group.notes}>{(note) => <em>“{note}”</em>}</For>
                        </span>
                        <span class="num right nowrap">
                          {group.amount}
                          {group.load ? ` · ${group.load}` : ""}
                          <Show when={group.rpe}>
                            <em>RPE {group.rpe}</em>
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

let rowCounter = 0;

function newRow(previous?: SetRow): SetRow {
  rowCounter++;

  return {
    key: `row-${rowCounter}`,
    exerciseId: previous?.exerciseId ?? "",
    unit: previous?.unit ?? "reps",
    amount: "",
    load: previous?.load ?? "",
    rpe: "",
    note: "",
  };
}

export function LogSession() {
  const vigla = useContext(ViglaContext);
  const navigate = useNavigate();
  const [date, setDate] = createSignal(() => vigla.today());
  const [length, setLength] = createSignal("30");
  const [rows, setRows] = createSignal<SetRow[]>([newRow()]);

  const action = createSaveAction<{ sets: number }>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: ({ sets }) => {
      vigla.toast(`Session with ${sets} ${sets === 1 ? "set" : "sets"} saved`);
      navigate("/vigla/training");
    },
  });

  const filter = createMemo(() => filterExercises(vigla.projection(), vigla.today()));
  const exercises = createMemo(() => [...filter().shown, ...filter().hidden]);

  const change = (key: string, patch: Partial<SetRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  /** Duration goals suggest seconds as the unit for their exercises. */
  const unitFor = (exerciseId: string): SetRow["unit"] => {
    const exercise = vigla.projection().exercises.get(exerciseId);

    const primary = [...(exercise?.contributions ?? [])].find(
      ([, weight]) => weight === "primary",
    )?.[0];

    return primary && vigla.projection().tracks.get(primary)?.kind === "duration"
      ? "seconds"
      : "reps";
  };

  function save() {
    action.submit({ sets: rows().length }, () => {
      const time = new Date();
      const isToday = date() === vigla.today();

      return sessionEvents(
        { date: date(), minutes: length(), rows: rows() },
        { sessionId: crypto.randomUUID(), setIds: rows().map(() => crypto.randomUUID()) },
        {
          time: isToday
            ? `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}:00`
            : "12:00:00",
          offsetMinutes: -time.getTimezoneOffset(),
        },
      );
    });
  }

  return (
    <Screen title="Log session" back="/vigla/training">
      <Show
        when={exercises().length}
        fallback={
          <article class="stack">
            <p>Add exercises first, then log their sets here.</p>
            <a role="button" href="/vigla/manage">
              Manage exercises
            </a>
          </article>
        }
      >
        <div class="row">
          <label class="grow">
            Date
            <input
              type="date"
              value={date()}
              max={vigla.today()}
              onInput={(event) => setDate(event.currentTarget.value)}
            />
          </label>
          <label class="minutes">
            Minutes
            <input
              inputmode="numeric"
              value={length()}
              onInput={(event) => setLength(event.currentTarget.value)}
            />
          </label>
        </div>
        <Show when={filter().hidden.length}>
          <p class="note">
            {filter().hidden.length} exercises need equipment you did not select today; they are
            listed last.
          </p>
        </Show>
        <section>
          <h2 class="sec-h">Sets</h2>
          <For each={rows()} keyed={(row) => row.key}>
            {(row, index) => (
              <article class="set">
                <div class="hd">
                  <b>Set {index() + 1}</b>
                  <button
                    type="button"
                    class="plain compact"
                    disabled={rows().length === 1}
                    onClick={() =>
                      setRows((current) => current.filter((entry) => entry.key !== row().key))
                    }
                  >
                    Remove
                  </button>
                </div>
                <label>
                  Exercise
                  <select
                    value={row().exerciseId}
                    onChange={(event) =>
                      change(row().key, {
                        exerciseId: event.currentTarget.value,
                        unit: unitFor(event.currentTarget.value),
                      })
                    }
                  >
                    <option value="">Choose…</option>
                    <For each={filter().shown}>
                      {(exercise) => <option value={exercise.id}>{exercise.name}</option>}
                    </For>
                    <Show when={filter().hidden.length}>
                      <optgroup label="Not possible with today's equipment">
                        <For each={filter().hidden}>
                          {(exercise) => <option value={exercise.id}>{exercise.name}</option>}
                        </For>
                      </optgroup>
                    </Show>
                  </select>
                </label>
                <div class="seg" role="group" aria-label={`Set ${index() + 1} unit`}>
                  <button
                    type="button"
                    aria-pressed={row().unit === "reps" ? "true" : "false"}
                    onClick={() => change(row().key, { unit: "reps" })}
                  >
                    Reps
                  </button>
                  <button
                    type="button"
                    aria-pressed={row().unit === "seconds" ? "true" : "false"}
                    onClick={() => change(row().key, { unit: "seconds" })}
                  >
                    Seconds
                  </button>
                </div>
                <div class="g2">
                  <label>
                    {row().unit === "reps" ? "Reps" : "Seconds"}
                    <input
                      inputmode="decimal"
                      value={row().amount}
                      onInput={(event) => change(row().key, { amount: event.currentTarget.value })}
                    />
                  </label>
                  <label>
                    Extra load, kg
                    <input
                      inputmode="decimal"
                      placeholder="−10 = assist"
                      value={row().load}
                      onInput={(event) => change(row().key, { load: event.currentTarget.value })}
                    />
                  </label>
                </div>
                <div class="g2">
                  <label>
                    RPE (optional)
                    <select
                      value={row().rpe}
                      onChange={(event) => change(row().key, { rpe: event.currentTarget.value })}
                    >
                      <option value="">—</option>
                      <For each={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}>
                        {(value) => <option value={String(value)}>{value}</option>}
                      </For>
                    </select>
                  </label>
                  <label>
                    Note
                    <input
                      placeholder="optional"
                      maxlength={limits.note}
                      value={row().note}
                      onInput={(event) => change(row().key, { note: event.currentTarget.value })}
                    />
                  </label>
                </div>
              </article>
            )}
          </For>
        </section>
        <button
          type="button"
          class="ghost"
          onClick={() => setRows((current) => [...current, newRow(current.at(-1))])}
        >
          + Add set
        </button>
        <Show when={action.error()}>
          <p role="alert">{action.error()}</p>
        </Show>
        <button type="button" disabled={action.busy()} onClick={save}>
          Finish session
        </button>
      </Show>
    </Screen>
  );
}
