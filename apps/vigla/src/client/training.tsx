import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import {
  localDate,
  openTestDay,
  schedule,
  trackName,
  trainingDistribution,
  type Projection,
  type Session,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen } from "./chrome.tsx";
import { sessionEvents, type SetRow } from "./forms.ts";
import { dayOfMonth, formatValue, monthDay, monthShort, weekday, weekOf } from "./format.ts";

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
  const view = () => (search.view === "distribution" ? "distribution" : "sessions");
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
  const dueToday = () => schedule(vigla.projection(), vigla.today()).daysUntil <= 0;

  return (
    <Screen>
      <div class="seg" role="group" aria-label="Training view">
        <button
          type="button"
          aria-pressed={view() === "sessions" ? "true" : "false"}
          onClick={() => setSearch({ view: undefined })}
        >
          Sessions
        </button>
        <button
          type="button"
          aria-pressed={view() === "distribution" ? "true" : "false"}
          onClick={() => setSearch({ view: "distribution" })}
        >
          Distribution
        </button>
      </div>
      <Show
        when={view() === "sessions"}
        fallback={
          <>
            <section>
              <h2 class="sec-h">
                Sets per goal · {monthDay(distribution().from)} – {monthDay(distribution().to)}
              </h2>
              <p class="note">Weighted sets: a primary contribution counts 1, a secondary 0.5.</p>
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
          </>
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
        <Show
          when={
            selected() === vigla.today() &&
            !testDates().has(vigla.today()) &&
            dueToday() &&
            !openTestDay(vigla.projection())
          }
        >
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
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);

  const exercises = createMemo(() =>
    [...vigla.projection().exercises.values()].filter((exercise) => !exercise.archived),
  );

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

  async function save() {
    if (saving()) return;
    const time = new Date();
    const isToday = date() === vigla.today();

    const checked = sessionEvents(
      { date: date(), minutes: length(), rows: rows() },
      { sessionId: crypto.randomUUID(), setIds: rows().map(() => crypto.randomUUID()) },
      {
        time: isToday
          ? `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}:00`
          : "12:00:00",
        offsetMinutes: -time.getTimezoneOffset(),
      },
    );

    if (!checked.ok) {
      setError(checked.error);

      return;
    }

    setSaving(true);

    try {
      await vigla.append(checked.value);
      vigla.toast(`Session with ${rows().length} ${rows().length === 1 ? "set" : "sets"} saved`);
      navigate("/vigla/training");
    } catch {
      setError("Could not save on this device. Try again.");
      setSaving(false);
    }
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
                    <For each={exercises()}>
                      {(exercise) => <option value={exercise.id}>{exercise.name}</option>}
                    </For>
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
                      maxlength={1000}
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
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <button type="button" disabled={saving()} onClick={() => void save()}>
          Finish session
        </button>
      </Show>
    </Screen>
  );
}
