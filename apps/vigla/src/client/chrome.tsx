import { createEffect, createMemo, createSignal, For, Show, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation } from "@solidjs/router";
import { deviceOf } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { isFinallyRejected, type StoredRecord } from "./event-store.ts";
import { isFinalRejection } from "../contracts/index.ts";
import { monthDay, rejectionText, relativeTime } from "./format.ts";
import { refusedDetails, syncLabel, syncSummary } from "./sync-status.ts";

/** A bottom sheet on the native modal dialog: focus containment, Escape and backdrop close. */
export function Sheet(props: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: JSX.Element;
}) {
  let dialog: HTMLDialogElement | undefined;

  createEffect(
    () => props.open,
    (open) => {
      if (!dialog) return;

      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    },
  );

  return (
    <dialog
      class="sheet"
      aria-label={props.title}
      ref={(element) => {
        dialog = element;
      }}
      onClose={() => props.onClose()}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class="grab" aria-hidden="true" />
      <h3>{props.title}</h3>
      <Show when={props.open}>
        <div class="sheet-body">{props.children}</div>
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

  return (
    <button
      type="button"
      class={{ pill: true, off: offline(), warn: vigla.unseenRefused() > 0 }}
      aria-label={`Sync status: ${label()}`}
      onClick={() => props.onOpen()}
    >
      <span class="dot" aria-hidden="true" />
      {label()}
    </button>
  );
}

/** Devices that wrote to this log, from the device part of each event's HLC. */
function devices(records: readonly StoredRecord[]) {
  const latest = new Map<string, string>();

  for (const record of records) {
    const device = deviceOf(record.event.id);

    if (device && (latest.get(device) ?? "") < record.event.occurredAt)
      latest.set(device, record.event.occurredAt);
  }

  return [...latest].sort(([, a], [, b]) => (a < b ? 1 : -1));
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
            },
          ]
        : [],
    ),
  );

  return (
    <Sheet open={props.open} title="Sync" onClose={props.onClose}>
      <article class="stack strong">
        <b>
          {vigla.sync().status.kind === "signed-out"
            ? "Signed out"
            : vigla.sync().status.kind === "outdated-client"
              ? "Update needed"
              : offline()
                ? "Offline"
                : vigla.sync().status.kind === "syncing"
                  ? "Syncing…"
                  : "Online"}
        </b>
        <span>{syncSummary(vigla.pending(), notSynced().length)}</span>
        <small>
          Last successful sync {relativeTime(vigla.sync().lastSyncedAt, vigla.now())}
          {offline() ? ". Syncs automatically when the connection returns." : "."}
        </small>
        <Show when={vigla.sync().status.kind === "backoff" && vigla.sync().error}>
          <small>{vigla.sync().error} Retrying automatically.</small>
        </Show>
        <Show when={vigla.sync().status.kind === "outdated-client"}>
          <small>The server uses a newer version. Reload the app to keep syncing.</small>
        </Show>
        <Show when={vigla.sync().serverBehind}>
          <small>
            The server is older than this app. Some changes wait on this device until it is updated.
          </small>
        </Show>
      </article>
      <Show when={Math.abs(skew() ?? 0) > 2 * 60 * 1000}>
        <p role="alert" class="note">
          This device's clock differs from the server by about{" "}
          {Math.round(Math.abs(skew() ?? 0) / 60000)} minutes. Check the date and time settings.
        </p>
      </Show>
      <Show when={notSynced().length}>
        <div>
          <h4 class="sec-h">Not synced</h4>
          <p class="note">
            The server refused these changes for good. They stay on this device but are not shown in
            Vigla. Enter them again if you still need them.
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
                  ? `${vigla.pending()} pending`
                  : `last change ${monthDay(device[1].slice(0, 10))}`}
              </small>
            </div>
          )}
        </For>
      </div>
      <button
        type="button"
        disabled={offline() || vigla.sync().status.kind === "syncing"}
        onClick={() => vigla.syncNow()}
      >
        Sync now
      </button>
      <button type="button" class="ghost" onClick={() => props.onClose()}>
        Close
      </button>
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
  full?: boolean;
  /** The content has its own h1, so the top bar title stays plain text. */
  ownHeading?: boolean;
  children: JSX.Element;
}) {
  const vigla = useContext(ViglaContext);
  const location = useLocation();
  const [syncOpen, setSyncOpen] = createSignal(false);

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
                <a class="back" href={back()} aria-label="Back">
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
