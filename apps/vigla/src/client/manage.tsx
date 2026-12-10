import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { AppSettings } from "@repo/shared/settings";
import {
  cadenceWeeks,
  equipmentLabels,
  requirementText,
  schedule,
  trackName,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen, SyncSheet } from "./chrome.tsx";
import { ExerciseSheet, GoalSheet, TrackSheet } from "./sheets.tsx";
import { EquipmentPresetSheet, EquipmentSheet, itemText } from "./equipment.tsx";
import { cadenceEvents } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import {
  changes,
  formatValue,
  monthDay,
  monthDayYear,
  relativeTime,
  weeks,
  weightLabel,
} from "./format.ts";

const cadenceChoices = Array.from(
  { length: cadenceWeeks.max - cadenceWeeks.min + 1 },
  (_, index) => cadenceWeeks.min + index,
);

export function Manage() {
  const vigla = useContext(ViglaContext);
  const [goalTrack, setGoalTrack] = createSignal<string | null>(null);
  const [exercise, setExercise] = createSignal<string | null>(null);
  const [newTrack, setNewTrack] = createSignal<string | null>(null);
  const [item, setItem] = createSignal<string | null>(null);
  const [preset, setPreset] = createSignal<string | null>(null);
  const equipment = createMemo(() => [...vigla.projection().equipment.values()]);
  const presets = createMemo(() => [...vigla.projection().equipmentPresets.values()]);
  const [syncOpen, setSyncOpen] = createSignal(false);

  const tracks = createMemo(() =>
    vigla.projection().trackOrder.flatMap((trackId) => {
      const track = vigla.projection().tracks.get(trackId);

      if (!track || track.archived) return [];

      const goal = [...vigla.projection().goals.values()].find(
        (entry) => entry.trackId === trackId && entry.status.kind === "active",
      );

      return [{ track, goal, name: trackName(vigla.projection(), trackId).name }];
    }),
  );

  const retired = createMemo(() =>
    [...vigla.projection().goals.values()].flatMap((goal) =>
      goal.status.kind === "retired" && goal.status.reason !== "replaced"
        ? [
            `${trackName(vigla.projection(), goal.trackId).name} (goal ${formatValue(goal.target)}, ${goal.status.reason} ${monthDay(goal.status.date)})`,
          ]
        : [],
    ),
  );

  const exercises = createMemo(() =>
    [...vigla.projection().exercises.values()].filter((entry) => !entry.archived),
  );

  const cadence = createMemo(() => schedule(vigla.projection(), vigla.today()));
  const savedWeeks = createMemo(() => String(cadence().everyWeeks));
  const [everyWeeks, setEveryWeeks] = createSignal(() => savedWeeks());

  const cadenceAction = createSaveAction<"cadence">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: () => vigla.toast("Test cadence saved"),
  });

  function saveCadence() {
    cadenceAction.submit("cadence", () => cadenceEvents(cadence(), everyWeeks(), vigla.today()));
  }

  return (
    <Screen>
      <section>
        <h2 class="sec-h">Goals</h2>
        <article class="list">
          <For each={tracks()} fallback={<p class="pad">Preparing the preset tracks…</p>}>
            {(entry, index) => (
              <button type="button" class="goal-row" onClick={() => setGoalTrack(entry.track.id)}>
                <span class="n">{index() + 1}</span>
                <span>
                  <span class="nm">{entry.name}</span>
                  <br />
                  <span class="meta">
                    {entry.goal
                      ? `target ${formatValue(entry.goal.target)} ${entry.track.unit}${entry.goal.targetDate ? ` by ${monthDayYear(entry.goal.targetDate)}` : ""}`
                      : "no active goal"}
                  </span>
                </span>
                <span class="val">{entry.goal ? "Edit ›" : "Set ›"}</span>
              </button>
            )}
          </For>
        </article>
        <button type="button" class="ghost" onClick={() => setNewTrack(crypto.randomUUID())}>
          + Add goal
        </button>
        <small>
          One active goal per track, tested in this order. Goals without a target are not tested.
          {retired().length ? ` Retired: ${retired().join("; ")}.` : ""}
        </small>
      </section>

      <section>
        <h2 class="sec-h">Exercises</h2>
        <Show when={exercises().length}>
          <article class="list">
            <For each={exercises()}>
              {(entry) => (
                <button type="button" class="ex-row" onClick={() => setExercise(entry.id)}>
                  <b>{entry.name}</b>
                  <span class="meta">Needs: {requirementText(entry.equipment)}</span>
                  <span class="chips">
                    <For each={[...entry.contributions]}>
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
        <button type="button" class="ghost" onClick={() => setExercise(crypto.randomUUID())}>
          + Add exercise
        </button>
      </section>

      <section>
        <h2 class="sec-h">Equipment</h2>
        <Show when={equipment().length}>
          <article class="list">
            <For each={equipment()}>
              {(entry) => (
                <button type="button" class="ex-row" onClick={() => setItem(entry.id)}>
                  <b>{itemText(entry)}</b>
                  <span class="meta">{equipmentLabels[entry.kind]}</span>
                </button>
              )}
            </For>
          </article>
        </Show>
        <button type="button" class="ghost" onClick={() => setItem(crypto.randomUUID())}>
          + Add equipment
        </button>
        <small>The floor is always available and needs no entry.</small>
      </section>

      <section>
        <h2 class="sec-h">Equipment presets</h2>
        <Show when={presets().length}>
          <article class="list">
            <For each={presets()}>
              {(entry) => (
                <button type="button" class="ex-row" onClick={() => setPreset(entry.id)}>
                  <b>{entry.name}</b>
                  <span class="meta">
                    {entry.equipmentIds
                      .flatMap((id) => {
                        const found = vigla.projection().equipment.get(id);

                        return found ? [itemText(found)] : [];
                      })
                      .join(", ") || "No equipment left"}
                  </span>
                </button>
              )}
            </For>
          </article>
        </Show>
        <button
          type="button"
          class="ghost"
          disabled={!equipment().length}
          onClick={() => setPreset(crypto.randomUUID())}
        >
          + Add preset
        </button>
        <small>
          {equipment().length
            ? "A preset, such as Gym or Park, selects its equipment on Training in one tap."
            : "Add equipment first, then group it into presets such as Gym or Park."}
        </small>
      </section>

      <section>
        <h2 class="sec-h">Test cadence</h2>
        <article class="stack">
          <label>
            Test week every
            <select
              value={everyWeeks()}
              onChange={(event) => setEveryWeeks(event.currentTarget.value)}
            >
              <For each={cadenceChoices}>
                {(count) => <option value={String(count)}>{weeks(count)}</option>}
              </For>
            </select>
          </label>
          <small>
            Weeks run Monday to Sunday.{" "}
            {cadence().since
              ? `This cadence applies from the week of ${monthDayYear(cadence().since!)}.`
              : "The first test week is the week of your first test day."}{" "}
            A test day anywhere in a test week counts; a late one counts only for the most recent
            missed test week. A new cadence applies from this week on, counted from your last test
            week; earlier weeks keep the cadence they had.
          </small>
          <Show when={cadenceAction.error()}>
            <p role="alert">{cadenceAction.error()}</p>
          </Show>
          <button type="button" class="ghost" disabled={cadenceAction.busy()} onClick={saveCadence}>
            Save cadence
          </button>
        </article>
      </section>

      <section>
        <h2 class="sec-h">Sync &amp; devices</h2>
        <article class="stack">
          <div class="sync-line">
            <span>
              {vigla.pending()
                ? `${changes(vigla.pending())} saved on this device, not yet synced`
                : "All changes synced"}
            </span>
          </div>
          <small>Last synced {relativeTime(vigla.sync().lastSyncedAt, vigla.now())}</small>
          <button type="button" class="ghost" onClick={() => setSyncOpen(true)}>
            Open sync details
          </button>
        </article>
      </section>

      <section>
        <h2 class="sec-h">Appearance</h2>
        <AppSettings
          appId="vigla"
          trigger={(open) => (
            <button type="button" class="ghost" onClick={open}>
              Theme settings
            </button>
          )}
        />
      </section>

      <section>
        <h2 class="sec-h">Account</h2>
        <article class="sync-line">
          <span>
            {vigla.user.name}
            <Show when={vigla.account.offline()}>
              <br />
              <small>Offline; session not checked yet</small>
            </Show>
          </span>
          <button type="button" class="ghost compact" onClick={() => void vigla.account.signOut()}>
            Sign out
          </button>
        </article>
        <a class="plain-link" href="/">
          ← All apps
        </a>
      </section>
      <GoalSheet trackId={goalTrack()} onClose={() => setGoalTrack(null)} />
      <ExerciseSheet exerciseId={exercise()} onClose={() => setExercise(null)} />
      <TrackSheet
        trackId={newTrack()}
        onClose={() => setNewTrack(null)}
        onCreated={(trackId) => {
          setNewTrack(null);
          setGoalTrack(trackId);
        }}
      />
      <EquipmentSheet equipmentId={item()} onClose={() => setItem(null)} />
      <EquipmentPresetSheet presetId={preset()} onClose={() => setPreset(null)} />
      <SyncSheet open={syncOpen()} onClose={() => setSyncOpen(false)} />
    </Screen>
  );
}
