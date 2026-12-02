import { createSignal, onSettled, Show } from "solid-js";
import {
  roomSnapshotSchema,
  type RoomSnapshot,
  type RoundAlertChange,
} from "../contracts/index.ts";
import { preferences, update, type Message, type Model } from "./round-alert-model.ts";
import { createShuffleSound } from "./shuffle-sound.ts";

type Permission = NotificationPermission | "unsupported";

function browserPermission(): Permission {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

export function createRoundAlerts(
  save: (change: RoundAlertChange, signal: AbortSignal) => Promise<unknown>,
) {
  let current: Model = { status: "waiting" };
  const [model, setModel] = createSignal<Model>(current);
  const [permission, setPermission] = createSignal(browserPermission());
  const controller = new AbortController();
  const sound = createShuffleSound();
  const originalTitle = document.title;
  let notification: Notification | undefined;
  let alertTitle: string | undefined;

  function clearAlert() {
    if (alertTitle !== undefined && document.title === alertTitle) document.title = originalTitle;
    alertTitle = undefined;
    notification?.close();
    notification = undefined;
  }

  function dispatch(message: Message) {
    if (controller.signal.aborted) return;
    const next = update(current, message);

    if (next.model === current) return;
    current = next.model;
    setModel(current);

    if (current.status === "expired") {
      controller.abort();
      clearAlert();
      sound.dispose();
    }

    if (next.command?.kind === "save") void savePreference(next.command.change);

    if (next.command?.kind === "alert") {
      const { room, preferences } = next.command;
      const text = `Round ${room.round} started`;
      clearAlert();
      alertTitle = `${text} · ${originalTitle}`;
      document.title = alertTitle;

      if (preferences.shuffleSound) sound.play();

      if (preferences.desktopNotifications && browserPermission() === "granted") {
        try {
          const alert = new Notification(text, { body: room.title, tag: `poker-${room.id}` });
          notification = alert;
          alert.onclick = () => {
            window.focus();
            alert.close();
          };
        } catch {
          // Some browsers expose the API but cannot show a notification from a tab.
        }
      }
    }
  }

  async function savePreference(change: RoundAlertChange) {
    try {
      const room = roomSnapshotSchema.parse(await save(change, controller.signal));
      dispatch({ kind: "saved", room, hidden: document.hidden });
    } catch {
      dispatch({
        kind: "saveFailed",
        error: "Could not save your round alert setting. Try changing it again.",
      });
    }
  }

  onSettled(() => {
    function syncBrowser() {
      setPermission(browserPermission());

      if (!document.hidden) clearAlert();
    }

    function unlock() {
      if (
        current.status === "waiting" ||
        (current.status === "joined" && preferences(current).shuffleSound)
      )
        void sound.unlock();
    }

    document.addEventListener("visibilitychange", syncBrowser);
    window.addEventListener("focus", syncBrowser);
    document.addEventListener("click", unlock, true);
    document.addEventListener("keydown", unlock, true);

    return () => {
      controller.abort();
      clearAlert();
      sound.dispose();
      document.removeEventListener("visibilitychange", syncBrowser);
      window.removeEventListener("focus", syncBrowser);
      document.removeEventListener("click", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
  });

  return {
    model,
    currentRoom: () => (current.status === "joined" ? current.room : null),
    snapshot: (room: RoomSnapshot) => dispatch({ kind: "snapshot", room, hidden: document.hidden }),
    expire: () => dispatch({ kind: "expired" }),
    change: (change: RoundAlertChange) => dispatch({ kind: "change", change }),
    permission,
    async requestPermission() {
      if (browserPermission() !== "default") return;

      try {
        await Notification.requestPermission();
      } catch {
        // The browser may reject the prompt rather than returning a permission value.
      } finally {
        if (!controller.signal.aborted) setPermission(browserPermission());
      }
    },
    preview: () => sound.preview(),
  };
}

export function RoundAlertSettings(props: { alerts: ReturnType<typeof createRoundAlerts> }) {
  const joined = () => {
    const model = props.alerts.model();

    return model.status === "joined" ? model : undefined;
  };

  const saveError = () => {
    const save = joined()?.save;

    return save?.status === "failed" ? save.error : undefined;
  };

  return (
    <Show when={joined()}>
      {(model) => (
        <fieldset disabled={model().save.status === "saving"}>
          <legend>New round alerts</legend>
          <label>
            <input
              type="checkbox"
              checked={preferences(model()).desktopNotifications}
              onChange={(event) =>
                props.alerts.change({
                  preference: "desktopNotifications",
                  enabled: event.currentTarget.checked,
                })
              }
            />
            Desktop notifications
          </label>
          <Show when={preferences(model()).desktopNotifications}>
            <Show when={props.alerts.permission() === "default"}>
              <button type="button" onClick={() => void props.alerts.requestPermission()}>
                Allow desktop notifications
              </button>
            </Show>
            <Show when={props.alerts.permission() === "denied"}>
              <small>Desktop notifications are blocked. Allow them in your browser settings.</small>
            </Show>
            <Show when={props.alerts.permission() === "unsupported"}>
              <small>Desktop notifications are unavailable in this browser.</small>
            </Show>
          </Show>
          <label>
            <input
              type="checkbox"
              checked={preferences(model()).shuffleSound}
              onChange={(event) =>
                props.alerts.change({
                  preference: "shuffleSound",
                  enabled: event.currentTarget.checked,
                })
              }
            />
            Card shuffle sound
          </label>
          <button type="button" onClick={() => void props.alerts.preview()}>
            Preview sound
          </button>
          <Show when={saveError()}>{(error) => <p role="alert">{error()}</p>}</Show>
        </fieldset>
      )}
    </Show>
  );
}
