import { createMemo, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createRouter } from "@solidjs/router";
import type { User } from "@repo/shared/contracts/auth";
import type { AccountControls } from "@repo/shared/account";
import { createAppStorage } from "@repo/shared/storage";
import { errorMessage } from "@repo/shared/validation";
import {
  InvalidEventError,
  localIso,
  missingPresetEvents,
  project,
  type EventDraft,
} from "../domain/index.ts";
import {
  isFinallyRejected,
  isPending,
  openEventStore,
  type EventStore,
  type StoredRecord,
} from "./event-store.ts";
import {
  init as syncInit,
  update as syncUpdate,
  type Command,
  type Message,
} from "./sync-model.ts";
import { runSync, withSyncLock } from "./sync-commands.ts";
import { appendErrorText } from "./save-model.ts";
import { registerServiceWorker } from "./register-sw.ts";
import { refusedSeenKey } from "./device-data.ts";
import { localToday } from "./format.ts";
import { trackKeyboard } from "./keyboard.ts";
import { ViglaContext, type UpdateState, type Vigla } from "./context.ts";
import { Today } from "./today.tsx";
import { Training } from "./training.tsx";
import { LiveSession } from "./live-session.tsx";
import { PastSession } from "./past-session.tsx";
import { SessionDetail } from "./session-detail.tsx";
import { Manage } from "./manage.tsx";
import { GoalDetail } from "./goal.tsx";
import { TestDayScreen } from "./test-day.tsx";
import { NotFound } from "./chrome.tsx";

type Phase = { kind: "opening" } | { kind: "failed"; error: string } | { kind: "ready" };

const appendDelayMs = 1500;
const intervalMs = 60_000;

/** Refused events the user dismissed, so the sync pill stops warning about them. */
function seenRefusals(userId: string) {
  const key = refusedSeenKey(userId);

  const storage = () => {
    try {
      return createAppStorage("vigla", localStorage);
    } catch {
      return null;
    }
  };

  return {
    read(): readonly string[] {
      try {
        const value: unknown = JSON.parse(storage()?.get(key) ?? "[]");

        return Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
      } catch {
        return [];
      }
    },
    write(ids: readonly string[]) {
      try {
        storage()?.set(key, JSON.stringify(ids));
      } catch {
        // Without storage the warning returns after a reload.
      }
    },
  };
}

/** Owns the device log, the projection and the sync loop for one signed-in user. */
export function ViglaApp(props: { user: User; account: AccountControls }) {
  const [phase, setPhase] = createSignal<Phase>({ kind: "opening" });
  const [records, setRecords] = createSignal<readonly StoredRecord[]>([]);
  const [syncModel, setSyncModel] = createSignal(syncInit());
  const [now, setNow] = createSignal(Date.now());
  const [online, setOnline] = createSignal(navigator.onLine);
  const [deviceId, setDeviceId] = createSignal("");
  const [message, setMessage] = createSignal<ToastMessage>({ text: "", error: false });
  const [update, setUpdate] = createSignal<UpdateState>({ kind: "none" });

  // Events the server refused for good leave the projection; retryable ones stay.
  const projection = createMemo(() =>
    project(
      records()
        .filter((record) => !isFinallyRejected(record))
        .map((record) => record.event),
    ),
  );

  const pending = createMemo(() => records().filter(isPending).length);
  const refusals = seenRefusals(props.user.id);
  const [seen, setSeen] = createSignal<readonly string[]>(refusals.read());

  const unseenRefused = createMemo(
    () =>
      records().filter((record) => isFinallyRejected(record) && !seen().includes(record.event.id))
        .length,
  );

  /** Keep the refused events listed, but stop warning about them. */
  function dismissRefused() {
    const ids = records()
      .filter(isFinallyRejected)
      .map((record) => record.event.id);

    refusals.write(ids);
    setSeen(ids);
  }

  let store: EventStore | null = null;
  let renderedRevision: number | null = null;
  let current = syncInit();
  let disposed = false;
  let persisted = false;
  onSettled(trackKeyboard);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let appendTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();

  const channel =
    "BroadcastChannel" in window ? new BroadcastChannel(`vigla-${props.user.id}`) : null;

  /** Tell this user's other tabs to re-read the shared IndexedDB log. */
  function notifyTabs() {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin and has no target origin parameter.
    channel?.postMessage({ kind: "changed" });
  }

  async function reload(force = false) {
    if (!store || disposed) return;

    const next = await store.changesSince(force ? null : renderedRevision);

    if (!next || disposed) return;

    if (next.revision < (renderedRevision ?? 0) || (!force && next.revision === renderedRevision))
      return;

    renderedRevision = next.revision;
    setRecords(next.records);
  }

  function toast(text: string, kind?: "error") {
    const error = kind === "error";
    setMessage({ text, error });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setMessage({ text: "", error }), error ? 6000 : 2600);
  }

  function dispatch(event: Message) {
    if (disposed) return;
    // Transition ordering stays synchronous; Solid renders the signal later.
    const transition = syncUpdate(current, event);
    current = transition.model;
    setSyncModel(current);

    for (const command of transition.commands) execute(command);
  }

  function execute(command: Command) {
    switch (command.kind) {
      case "sync": {
        // The model starts syncing only after `store-opened`, so the store is set.
        const active = store;

        if (!active) return;
        void withSyncLock(props.user.id, async () => {
          try {
            return await runSync(active, { userId: props.user.id, signal: controller.signal });
          } finally {
            await reload();
          }
        })
          .then((outcome) => {
            dispatch({ kind: "finished", requestId: command.requestId, outcome, now: Date.now() });
          })
          .catch((error: unknown) => {
            dispatch({
              kind: "finished",
              requestId: command.requestId,
              outcome: {
                kind: "failed",
                message: errorMessage(error, "Sync failed."),
              },
              now: Date.now(),
            });
          });
        break;
      }

      case "schedule-retry":
        clearTimeout(retryTimer);
        retryTimer = setTimeout(
          () => dispatch({ kind: "trigger", reason: "retry" }),
          Math.max(0, command.at - Date.now()),
        );
        break;
      case "cancel-retry":
        clearTimeout(retryTimer);
        break;
      case "expire-session":
        props.account.expire(
          command.reason === "wrong-account"
            ? `This browser is now signed in to another account. Sign in as ${props.user.name} to sync this log; its changes stay on this device.`
            : undefined,
        );
        break;
      case "notify-tabs":
        notifyTabs();
        break;
      case "server-reached":
        if (props.account.offline()) props.account.retry();
        break;
      case "first-sync-complete":
        // Presets are seeded only once the server log has been pulled: an empty log
        // receives all of them, an existing one only presets added in later versions.
        void seedPresets().catch((error: unknown) => toast(appendErrorText(error)));
        break;
    }
  }

  /** Read the stored log directly: the records signal may not have flushed yet. */
  async function seedPresets() {
    if (!store || disposed) return;
    const stored = await store.all();

    const drafts = missingPresetEvents(
      project(stored.filter((record) => !isFinallyRejected(record)).map((record) => record.event)),
    );

    if (drafts.length && !disposed) await append(drafts);
  }

  async function append(drafts: readonly EventDraft[], occurredAt?: string) {
    if (!store || !drafts.length) return;
    const time = Date.now();

    try {
      await store.append(props.user.id, drafts, time, occurredAt ?? localIso(time));
    } catch (error) {
      // An invalid event is a bug in a form; log it for the developer console.
      if (error instanceof InvalidEventError) console.error(error);
      throw error;
    }

    await reload();
    notifyTabs();

    if (!persisted) {
      persisted = true;
      void navigator.storage?.persist?.().catch(() => false);
    }

    // Batch bursts of edits without postponing the sync while editing continues.
    appendTimer ??= setTimeout(() => {
      appendTimer = undefined;
      dispatch({ kind: "trigger", reason: "append" });
    }, appendDelayMs);
  }

  onSettled(() => {
    const visible = () => document.visibilityState === "visible";

    const onOnline = () => {
      setOnline(true);
      dispatch({ kind: "trigger", reason: "online" });
    };

    const onOffline = () => {
      setOnline(false);
      dispatch({ kind: "went-offline" });
    };

    const onVisibility = () => {
      if (!visible()) return;
      setNow(Date.now());
      dispatch({ kind: "trigger", reason: "visible" });
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);

    const clock = setInterval(() => setNow(Date.now()), 30_000);

    const interval = setInterval(() => {
      if (visible()) dispatch({ kind: "trigger", reason: "interval" });
    }, intervalMs);

    // Tabs still running an older build can write records without advancing the revision.
    if (channel) channel.onmessage = (event) => void reload(event.data === "changed");
    const unregister = registerServiceWorker((apply) => setUpdate({ kind: "available", apply }));

    void openEventStore(props.user.id)
      .then(async (opened) => {
        if (disposed) {
          opened.close();

          return;
        }

        store = opened;
        setDeviceId(await opened.deviceId());
        await reload();
        setPhase({ kind: "ready" });
        dispatch({ kind: "store-opened" });
      })
      .catch(() =>
        setPhase({
          kind: "failed",
          error:
            "This browser cannot store Vigla data on this device. Private browsing or blocked site data can cause this.",
        }),
      );

    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(toastTimer);
      clearTimeout(appendTimer);
      clearTimeout(retryTimer);
      clearInterval(clock);
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      channel?.close();
      unregister();
      store?.close();
    };
  });

  // Screens seen in this app since it opened; the first one has nothing to go back to.
  let lastPath: string | null = null;
  let screens = 0;

  const vigla: Vigla = {
    user: props.user,
    account: props.account,
    records,
    projection,
    pending,
    unseenRefused,
    dismissRefused,
    append,
    sync: syncModel,
    syncNow: () => dispatch({ kind: "trigger", reason: "manual" }),
    online,
    deviceId,
    now,
    today: () => localToday(now()),
    toast,
    update,
    visited(path) {
      if (path === lastPath) return;
      lastPath = path;
      screens++;
    },
    canGoBack: () => screens > 1,
  };

  const Router = createRouter({
    base: "/vigla",
    routes: [
      { path: "/", component: Today },
      { path: "/training", component: Training },
      { path: "/training/log", component: LiveSession },
      { path: "/training/log/past", component: PastSession },
      { path: "/training/session/:sessionId", component: SessionDetail },
      { path: "/manage", component: Manage },
      { path: "/goal/:trackId", component: GoalDetail },
      { path: "/test", component: TestDayScreen },
      { path: "*404", component: NotFound },
    ],
  });

  return (
    <ViglaContext value={vigla}>
      <Show
        when={phase().kind === "ready"}
        fallback={
          <main class="signed-out">
            <p role={phase().kind === "failed" ? "alert" : "status"}>
              {(() => {
                const value = phase();

                return value.kind === "failed" ? value.error : "Opening your log…";
              })()}
            </p>
          </main>
        }
      >
        <Router />
      </Show>
      <Toast message={message()} />
    </ViglaContext>
  );
}

type ToastMessage = { text: string; error: boolean };

function Toast(props: { message: ToastMessage }): JSX.Element {
  return (
    <div
      class={{ toast: true, show: !!props.message.text, error: props.message.error }}
      role="status"
      aria-live="polite"
      // The alert next to the input already announces an error.
      aria-hidden={props.message.error ? "true" : undefined}
    >
      {props.message.text}
    </div>
  );
}
