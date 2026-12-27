import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { AppSettings } from "@repo/shared/settings";
import { cadenceWeeks, equipmentLabels, schedule, trackName } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Screen, SyncSheet } from "./chrome.tsx";
import { GoalSheet } from "./goal-sheet.tsx";
import { TrackSheet } from "./new-goal-sheet.tsx";
import { EquipmentPresetSheet, EquipmentSheet } from "./equipment.tsx";
import { cadenceEvents } from "./test-day-events.ts";
import { createSaveAction } from "./save-action.ts";
import { syncSummary } from "./sync-status.ts";
import { dateText, itemText, monthDayYear, relativeTime, valueText, weeks } from "./format.ts";
import { isFinallyRejected } from "./event-store.ts";
import { removeDeviceData } from "./device-data.ts";
import {
  init as removalInit,
  update as removalUpdate,
  type Message as RemovalMessage,
} from "./remove-data-model.ts";

const cadenceChoices = Array.from(
  { length: cadenceWeeks.max - cadenceWeeks.min + 1 },
  (_, index) => cadenceWeeks.min + index,
);

export function Manage() {
  const vigla = useContext(ViglaContext);
  const [goalTrack, setGoalTrack] = createSignal<string | null>(null);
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

  // Retired targets and archived goals keep their goal pages.
  const retired = createMemo(() =>
    [...vigla.projection().goals.values()].flatMap((goal) => {
      if (goal.status.kind !== "retired" || goal.status.reason === "replaced") return [];
      const track = vigla.projection().tracks.get(goal.trackId);

      return [
        {
          id: goal.id,
          trackId: goal.trackId,
          name: trackName(vigla.projection(), goal.trackId).name,
          text: `target ${valueText(goal.target, track?.unit ?? "")}, ${goal.status.reason} ${dateText(goal.status.date, vigla.today())}${track?.archived ? " · goal archived" : ""}`,
        },
      ];
    }),
  );

  const archived = createMemo(() =>
    [...vigla.projection().tracks.values()].flatMap((track) =>
      track.archived && !retired().some((entry) => entry.trackId === track.id)
        ? [{ trackId: track.id, name: trackName(vigla.projection(), track.id).name }]
        : [],
    ),
  );

  const goalLink = (trackId: string) => `/vigla/goal/${encodeURIComponent(trackId)}`;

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
          <For each={tracks()} fallback={<p class="pad">Preparing the preset goals…</p>}>
            {(entry, index) => (
              <div class="goal-row">
                <span class="n">{index() + 1}</span>
                <span>
                  <a class="nm" href={goalLink(entry.track.id)}>
                    {entry.name}
                  </a>
                  <br />
                  <span class="meta">
                    {entry.goal
                      ? `target ${valueText(entry.goal.target, entry.track.unit)}${entry.goal.targetDate ? ` by ${monthDayYear(entry.goal.targetDate)}` : ""}`
                      : "no target, not tested"}
                  </span>
                </span>
                <button
                  type="button"
                  class="ghost compact"
                  aria-label={`${entry.goal ? "Edit" : "Set"} target: ${entry.name}`}
                  onClick={() => setGoalTrack(entry.track.id)}
                >
                  {entry.goal ? "Edit ›" : "Set ›"}
                </button>
              </div>
            )}
          </For>
        </article>
        <button type="button" class="ghost" onClick={() => setNewTrack(crypto.randomUUID())}>
          + Add goal
        </button>
        <small>
          Test days cover every goal with a target, in this order. Exercises and their goal links
          are in Training › Exercises.
        </small>
        <Show when={retired().length || archived().length}>
          <h3 class="sec-h">Retired targets and archived goals</h3>
          <ul class="plain-list">
            <For each={retired()}>
              {(entry) => (
                <li>
                  <a href={goalLink(entry.trackId)}>{entry.name}</a> <small>{entry.text}</small>
                </li>
              )}
            </For>
            <For each={archived()}>
              {(entry) => (
                <li>
                  <a href={goalLink(entry.trackId)}>{entry.name}</a> <small>goal archived</small>
                </li>
              )}
            </For>
          </ul>
        </Show>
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
              {syncSummary(
                vigla.pending(),
                vigla.unseenRefused(),
                vigla.sync().status.kind === "backoff",
              )}
            </span>
          </div>
          <small>
            Last successful sync {relativeTime(vigla.sync().lastSyncedAt, vigla.now())}
            {vigla.sync().status.kind === "backoff" ? "; retrying automatically." : ""}
          </small>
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
        <WeeklyEmail />
        <RemoveDeviceData />
        <a class="plain-link" href="/">
          ← All apps
        </a>
      </section>
      <GoalSheet trackId={goalTrack()} onClose={() => setGoalTrack(null)} />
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

/** The choice is an event like any other change, so it also works offline. */
function WeeklyEmail() {
  const vigla = useContext(ViglaContext);
  const enabled = () => vigla.projection().weeklyMail;

  const [asking, setAsking] = createSignal(false);

  const action = createSaveAction<"on" | "off" | "send">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (done) => {
      setAsking(done === "on");
      vigla.toast(
        done === "send"
          ? vigla.online()
            ? "Sending last week's email"
            : "Last week's email is sent once you are online"
          : `Weekly email ${done}`,
      );
    },
  });

  return (
    <article class="stack">
      <label class="check">
        <input
          type="checkbox"
          role="switch"
          aria-describedby="vigla-weekly-email-note"
          checked={enabled()}
          disabled={action.busy()}
          onChange={(event) => {
            const next = event.currentTarget.checked;

            // The switch shows the stored choice; it moves once the change is saved.
            event.currentTarget.checked = enabled();
            action.submit(next ? "on" : "off", () => ({
              ok: true,
              value: [{ type: "mail.weekly-set", payload: { enabled: next } }],
            }));
          }}
        />
        Weekly email
      </label>
      <small id="vigla-weekly-email-note">
        Monday morning: the next test week and last week's sets per goal.
      </small>
      <Show when={asking() && enabled()}>
        <div class="stack confirm" role="group" aria-label="Last week's email">
          <p>Send last week's email now?</p>
          <div class="row">
            <button
              type="button"
              class="grow"
              disabled={action.busy()}
              onClick={() =>
                action.submit("send", () => ({
                  ok: true,
                  value: [{ type: "mail.last-week-requested", payload: {} }],
                }))
              }
            >
              Send now
            </button>
            <button type="button" class="ghost grow" onClick={() => setAsking(false)}>
              Not now
            </button>
          </div>
        </div>
      </Show>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
    </article>
  );
}

const localStorageOrNull = () => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

/** Sign out, then remove this user's log and drafts from the browser. */
function RemoveDeviceData() {
  const vigla = useContext(ViglaContext);
  let current = removalInit();
  const [removal, setRemoval] = createSignal(current);
  const refused = createMemo(() => vigla.records().filter(isFinallyRejected).length);

  function dispatch(message: RemovalMessage) {
    // Transition ordering stays synchronous; Solid renders the signal later.
    const transition = removalUpdate(current, message);
    current = transition.model;
    setRemoval(current);

    for (const command of transition.commands)
      if (command.kind === "sign-out-and-remove") void signOutAndRemove();
  }

  async function signOutAndRemove() {
    const userId = vigla.user.id;

    if (!(await vigla.account.signOut())) {
      dispatch({ kind: "sign-out-failed" });

      return;
    }

    // Signed out: this screen is gone and the log closes as Vigla unmounts.
    await removeDeviceData(userId, { indexedDB, storage: localStorageOrNull() }).catch(
      (error: unknown) => console.error("Vigla could not remove this device's data", error),
    );
  }

  const error = () => {
    const value = removal();

    return value.kind === "failed" ? value.error : "";
  };

  return (
    <div class="danger">
      <Show
        when={removal().kind === "confirming" || removal().kind === "removing"}
        fallback={
          <button type="button" class="ghost" onClick={() => dispatch({ kind: "ask" })}>
            Sign out and remove this device's data…
          </button>
        }
      >
        <p>
          Sign out, then remove Vigla's log, unsaved drafts and device ID from this browser. Synced
          data stays on the server and returns when you sign in again.
        </p>
        <Show when={refused()}>
          <p>
            {refused() === 1
              ? "1 change the server refused is"
              : `${refused()} changes the server refused are`}{" "}
            only on this device and will be lost.
          </p>
        </Show>
        <div class="row">
          <button
            type="button"
            class="grow"
            disabled={removal().kind === "removing"}
            onClick={() =>
              dispatch({
                kind: "confirm",
                facts: {
                  pending: vigla.pending(),
                  connected: vigla.online() && !vigla.account.offline(),
                },
              })
            }
          >
            {removal().kind === "removing" ? "Signing out…" : "Remove and sign out"}
          </button>
          <button
            type="button"
            class="ghost grow"
            disabled={removal().kind === "removing"}
            onClick={() => dispatch({ kind: "cancel" })}
          >
            Cancel
          </button>
        </div>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </div>
  );
}
