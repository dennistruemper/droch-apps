import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import { parseHlc, recoveryDevicePrefix, serverDevicePrefix } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { isFinallyRejected, type StoredRecord } from "./event-store.ts";
import { isFinalRejection } from "../contracts/index.ts";
import { rejectionText, relativeTime } from "./format.ts";
import {
  hiddenDependents,
  hiddenDependentsText,
  refusedDetails,
  syncLabel,
  syncState,
  syncSummary,
} from "./sync-status.ts";

const SheetContext = createContext<{ setChanged: (changed: boolean) => void } | null>(null);

/**
 * A form inside a sheet reports whether it holds unsaved changes. Closing the sheet
 * (Close, Escape or the backdrop) then asks before the changes are lost.
 */
export function useSheetChanges(changed: () => boolean) {
  const sheet = useContext(SheetContext);

  createEffect(changed, (value) => sheet?.setChanged(value));
  onSettled(() => () => sheet?.setChanged(false));
}

/**
 * A bottom sheet on the native modal dialog: focus containment, a visible Close, and
 * Escape and backdrop close. A `tall` sheet keeps its full height however little it
 * holds, so a search at its top never moves or slips behind a keyboard. With unsaved changes every way of closing asks first.
 */
export function Sheet(props: {
  open: boolean;
  title: string;
  tall?: boolean;
  onClose: () => void;
  children: JSX.Element;
}) {
  let dialog: HTMLDialogElement | undefined;
  let heading: HTMLHeadingElement | undefined;
  let keep: HTMLButtonElement | undefined;
  // Read at the tap, not a signal still waiting for a flush.
  let changed = false;
  const [asking, setAsking] = createSignal(false);

  const sheet = {
    setChanged(value: boolean) {
      changed = value;

      if (!value) setAsking(false);
    },
  };

  function requestClose() {
    if (!changed) {
      props.onClose();

      return;
    }

    setAsking(true);
    // Show the question at the top of the sheet, with its safe choice focused.
    requestAnimationFrame(() => {
      if (dialog) dialog.scrollTop = 0;
      keep?.focus();
    });
  }

  function discard() {
    changed = false;
    setAsking(false);
    props.onClose();
  }

  createEffect(
    () => props.open,
    (open) => {
      if (!dialog) return;

      if (open && !dialog.open) {
        dialog.showModal();
        // Not Close, which showModal would focus and outline as if it came first.
        heading?.focus();
      } else if (!open && dialog.open) dialog.close();

      if (!open) {
        changed = false;
        setAsking(false);
      }
    },
  );

  return (
    <dialog
      class={{ sheet: true, tall: !!props.tall }}
      aria-label={props.title}
      ref={(element) => {
        dialog = element;
      }}
      onCancel={(event) => {
        // Escape asks first when there are unsaved changes.
        event.preventDefault();
        requestClose();
      }}
      onClose={() => props.onClose()}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div class="grab" aria-hidden="true" />
      <div class="sheet-head">
        <h3
          tabindex="-1"
          ref={(element) => {
            heading = element;
          }}
        >
          {props.title}
        </h3>
        <button type="button" class="ghost compact" onClick={requestClose}>
          Close
        </button>
      </div>
      <Show when={asking()}>
        <div class="confirm stack" role="alert">
          <p>Discard your changes?</p>
          <div class="row">
            <button type="button" class="grow" onClick={discard}>
              Discard changes
            </button>
            <button
              type="button"
              class="ghost grow"
              ref={(element) => {
                keep = element;
              }}
              onClick={() => setAsking(false)}
            >
              Keep editing
            </button>
          </div>
        </div>
      </Show>
      <Show when={props.open}>
        <SheetContext value={sheet}>
          <div class="sheet-body">{props.children}</div>
        </SheetContext>
      </Show>
    </dialog>
  );
}

export function SyncPill(props: { onOpen: () => void }) {
  const vigla = useContext(ViglaContext);
  const offline = () => !vigla.online() || vigla.sync().status.kind === "offline";

  const label = () =>
    syncLabel({
      status: vigla.sync().status.kind,
      pending: vigla.pending(),
      refused: vigla.unseenRefused(),
      online: !offline(),
    });

  const failing = () => vigla.sync().status.kind === "backoff";

  return (
    <button
      type="button"
      class={{ pill: true, off: offline() || failing(), warn: vigla.unseenRefused() > 0 }}
      aria-label={`Sync status: ${label()}`}
      title={`Last successful sync ${relativeTime(vigla.sync().lastSyncedAt, vigla.now())}`}
      onClick={() => props.onOpen()}
    >
      <span class="dot" aria-hidden="true" />
      {label()}
    </button>
  );
}

/**
 * Devices that wrote to this log and when each last wrote, from the HLC of each
 * event: its record time, not the domain time a past session was logged for.
 */
function devices(records: readonly StoredRecord[]) {
  const latest = new Map<string, number>();

  for (const record of records) {
    const hlc = parseHlc(record.event.id);

    if (
      hlc &&
      !hlc.deviceId.startsWith(recoveryDevicePrefix) &&
      !hlc.deviceId.startsWith(serverDevicePrefix) &&
      (latest.get(hlc.deviceId) ?? 0) < hlc.wall
    )
      latest.set(hlc.deviceId, hlc.wall);
  }

  return [...latest].sort(([, a], [, b]) => b - a);
}

export function SyncSheet(props: { open: boolean; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const offline = () => !vigla.online() || vigla.sync().status.kind === "offline";
  const skew = () => vigla.sync().clockSkewMs;
  const known = createMemo(() => devices(vigla.records()));

  const notSynced = createMemo(() =>
    vigla.records().flatMap((record) =>
      isFinallyRejected(record) && isFinalRejection(record.rejected)
        ? [
            {
              record,
              reason: record.rejected,
              details: refusedDetails(record.event, vigla.projection()),
              hidden: hiddenDependentsText(
                hiddenDependents(record.event, vigla.projection().orphans),
              ),
            },
          ]
        : [],
    ),
  );

  return (
    <Sheet open={props.open} title="Sync" onClose={props.onClose}>
      <article class="stack strong">
        <b>{syncState(vigla.sync().status.kind, !offline())}</b>
        <span>Signed in as {vigla.user.name}</span>
        <span>
          {syncSummary(vigla.pending(), notSynced().length, vigla.sync().status.kind === "backoff")}
        </span>
        <small>
          Last successful sync {relativeTime(vigla.sync().lastSyncedAt, vigla.now())}
          {offline() ? ". Syncs automatically when the connection returns." : "."}
        </small>
        <Show when={vigla.sync().status.kind === "backoff"}>
          <small>
            {vigla.sync().error || "The server cannot be reached."} Retrying automatically.
          </small>
        </Show>
        <Show when={vigla.sync().status.kind === "outdated-client"}>
          <small>The server uses a newer version. Reload the app to keep syncing.</small>
        </Show>
        <Show when={vigla.sync().waiting.includes("unknown-type")}>
          <small>
            The server is older than this app. Some changes wait on this device until it is updated.
          </small>
        </Show>
        <Show when={vigla.sync().waiting.includes("quota")}>
          <small role="alert">
            Your Vigla log reached the server's storage limit. New changes stay on this device and
            are not backed up.
          </small>
        </Show>
      </article>
      <Show when={Math.abs(skew() ?? 0) > 2 * 60 * 1000}>
        <p role="alert" class="note">
          This device's clock differs from the server by about{" "}
          {Math.round(Math.abs(skew() ?? 0) / 60000)} minutes. Check the date and time settings.
        </p>
      </Show>
      <Show when={vigla.sync().waiting.includes("clock-ahead")}>
        <p role="alert" class="note">
          Some changes were saved while this device's clock was more than a day ahead. They stay on
          this device and sync once that time is reached. Check the date and time settings.
        </p>
      </Show>
      <Show when={notSynced().length}>
        <div>
          <h4 class="sec-h">Not synced</h4>
          <p class="note">
            These changes are saved on this device and left out of your synced history.
          </p>
          <ul class="not-synced">
            <For each={notSynced()}>
              {(entry) => (
                <li>
                  <span>
                    <b>{entry.details.title}</b>
                    {entry.details.date ? ` · ${entry.details.date}` : ""}
                    <Show when={entry.details.details}>
                      <br />
                      {entry.details.details}
                    </Show>
                    <Show when={entry.hidden}>
                      <br />
                      <small>{entry.hidden}</small>
                    </Show>
                  </span>
                  <small>{rejectionText(entry.reason)}</small>
                  <Show when={entry.details.reenter}>
                    {(href) => (
                      <a
                        role="button"
                        class="ghost compact"
                        href={href()}
                        onClick={() => props.onClose()}
                      >
                        Enter again
                      </a>
                    )}
                  </Show>
                </li>
              )}
            </For>
          </ul>
          <Show when={vigla.unseenRefused()}>
            <button type="button" class="ghost" onClick={() => vigla.dismissRefused()}>
              Dismiss warning
            </button>
          </Show>
        </div>
      </Show>
      <Show when={vigla.projection().unknown.length}>
        <p role="alert" class="note">
          Some entries were made with a newer version of Vigla. Update the app to see them; they
          stay synced meanwhile.
        </p>
      </Show>
      <div>
        <h4 class="sec-h">Devices</h4>
        <For each={known()} fallback={<p class="note">No entries yet.</p>}>
          {(device) => (
            <div class="device">
              <span>
                <b>
                  {device[0] === vigla.deviceId()
                    ? "This device"
                    : `Device ${device[0].slice(0, 6)}`}
                </b>
              </span>
              <small>
                {device[0] === vigla.deviceId()
                  ? `${vigla.pending()} pending · last change ${relativeTime(device[1], vigla.now())}`
                  : `last change ${relativeTime(device[1], vigla.now())}`}
              </small>
            </div>
          )}
        </For>
      </div>
      <button
        type="button"
        disabled={offline() || vigla.sync().status.kind === "syncing"}
        aria-describedby="vigla-sync-now-reason"
        onClick={() => vigla.syncNow()}
      >
        Sync now
      </button>
      <Show when={offline() || vigla.sync().status.kind === "syncing"}>
        <small id="vigla-sync-now-reason">
          {offline() ? "Sync now needs a connection." : "Syncing right now."}
        </small>
      </Show>
    </Sheet>
  );
}

const tabs = [
  {
    href: "/vigla/",
    label: "Today",
    match: (path: string) => path === "/vigla/" || path === "/vigla",
  },
  {
    href: "/vigla/training",
    label: "Training",
    match: (path: string) => path.startsWith("/vigla/training"),
  },
  {
    href: "/vigla/manage",
    label: "Manage",
    match: (path: string) => path.startsWith("/vigla/manage"),
  },
] as const;

function TabIcon(props: { label: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <Show
        when={props.label === "Today"}
        fallback={
          <Show when={props.label === "Training"} fallback={<path d="M4 6h16M4 12h16M4 18h10" />}>
            <path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" />
          </Show>
        }
      >
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </Show>
    </svg>
  );
}

/**
 * Screen chrome from the approved dummy: sticky top bar with sync pill, content,
 * and bottom tabs. Focus screens (test day) hide the tabs.
 */
export function Screen(props: {
  title?: string;
  back?: string;
  /** Back returns to the previous Vigla screen when there is one, else to `back`. */
  backHistory?: boolean;
  full?: boolean;
  /** The content has its own h1, so the top bar title stays plain text. */
  ownHeading?: boolean;
  children: JSX.Element;
}) {
  const vigla = useContext(ViglaContext);
  const location = useLocation();
  const navigate = useNavigate();
  const [syncOpen, setSyncOpen] = createSignal(false);

  // Count the screens visited in this app, so Back knows whether history stays inside it.
  createEffect(
    () => location.pathname + location.search,
    (path) => vigla.visited(path),
  );

  return (
    <>
      <header class="top">
        <div class="brand">
          <Show
            when={props.back}
            fallback={
              <h1>
                <strong>Vigla</strong>
                <span class="visually-hidden">
                  {" "}
                  · {tabs.find((tab) => tab.match(location.pathname))?.label}
                </span>
              </h1>
            }
          >
            {(back) => (
              <>
                <a
                  class="back"
                  href={back()}
                  aria-label="Back"
                  onClick={(event) => {
                    if (!props.backHistory) return;
                    event.preventDefault();

                    if (vigla.canGoBack()) history.back();
                    else navigate(back());
                  }}
                >
                  ‹
                </a>
                <Show when={!props.ownHeading} fallback={<span class="title">{props.title}</span>}>
                  <h1 class="title">{props.title}</h1>
                </Show>
              </>
            )}
          </Show>
        </div>
        <SyncPill onOpen={() => setSyncOpen(true)} />
      </header>
      <Show when={vigla.update().kind === "available"}>
        <div class="update" role="status">
          <span>A new version of Vigla is ready.</span>
          <button
            type="button"
            class="ghost"
            onClick={() => {
              const value = vigla.update();

              if (value.kind === "available") value.apply();
            }}
          >
            Reload
          </button>
        </div>
      </Show>
      <main class={{ content: true, full: !!props.full }}>{props.children}</main>
      <Show when={!props.full}>
        <nav class="tabs" aria-label="Sections">
          <div class="in">
            <For each={tabs}>
              {(tab) => (
                <a href={tab.href} aria-current={tab.match(location.pathname) ? "page" : undefined}>
                  <TabIcon label={tab.label} />
                  {tab.label}
                </a>
              )}
            </For>
          </div>
        </nav>
      </Show>
      <SyncSheet open={syncOpen()} onClose={() => setSyncOpen(false)} />
    </>
  );
}

export function NotFound() {
  return (
    <Screen title="Not found" back="/vigla/" ownHeading>
      <h1>Page not found</h1>
      <a href="/vigla/">Back to Vigla</a>
    </Screen>
  );
}
