# Vigla architecture

This document describes the implemented first release (plan phases 0–2 plus the
parts of phases 3 and 4 the dummy needs). The target design and remaining work
are in the [plan](plan.md). Settled rules are in [decisions](decisions.md).

## Package layout

`@repo/vigla` exports `./contracts`, `./domain` and `./server`.

| Folder           | Contents                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/`    | Pure, browser-safe code: `hlc.ts`, `envelope.ts`, `events.ts` (catalogue, payload schemas, upcasters, `stampEvents`), `projection.ts`, `presets.ts`, `progress.ts`.             |
| `src/contracts/` | `appDefinition` (with `serviceWorker`), sync limits, request and response schemas.                                                                                              |
| `src/server/`    | `schema.ts` (events table), `store.ts` (push, pull, erase), `index.ts` (`createRoutes`).                                                                                        |
| `src/client/`    | IndexedDB store, sync model and adapter, test-day model, form event builders, chart geometry, screens, `vigla.css`, `sw.ts` with its pure `sw-routes.ts`, and `register-sw.ts`. |
| `public/`        | `manifest.webmanifest` and icons.                                                                                                                                               |

The account flow comes from `@repo/shared/account`. Vigla passes its texts, a
cached user and a `rememberUser` callback that stores the last user through
`createAppStorage("vigla", localStorage)`.

## Domain

- **HLC IDs.** `"<13-digit wall ms>:<4-digit counter>:<deviceId>"` sorts as a
  string. `tick` advances local time and `receive` merges remote IDs. A counter
  overflow moves to the next millisecond.
- **Envelope.** `{ id, type, version, actorId, occurredAt, payload }`. `occurredAt`
  is the local ISO time with offset; its first ten characters are the local date.
- **Catalogue.** `readPayload` validates a payload with the schema for its version
  and upcasts it to the latest version. Unknown types or versions are kept raw and
  reported as `unknown` in the projection.
- **Projection.** `project(events)` sorts by HLC and folds. It never throws.
  Definitions use last edit wins by HLC. A void always wins. A later `goal.set`
  retires the previous active goal on the same track as `replaced`. The latest
  skip or result decides a test-day entry. Events for unknown entities are kept as
  orphans. Permutation tests check that the arrival order does not matter.
- **Presets.** Seven metrics and tracks with deterministic `preset:` IDs and the
  fixed interleaved test order. The client emits them once, after the first sync
  confirms an empty log; concurrent seeding collapses on the shared IDs.
- **Progress.** `goalSummary`, `goalTable`, `schedule` (28 days from the first
  completed test day unless a cadence event sets an anchor) and
  `trainingDistribution` (primary sets count 1, secondary 0.5). Everything takes
  `today` as an argument.

## Server

- One `events` table in `vigla.sqlite`, `server_seq` autoincrement, unique HLC `id`,
  raw payload JSON and a SHA-256 digest of the canonical event. A trigger aborts
  every `UPDATE`.
- `POST /api/vigla/sync`: no-store, 503 until ready, Origin check (403), body
  limit 512 KiB (413), session required (401), request schema (400). Push and
  pull run in one transaction per request. Each pushed event is classified as
  acknowledged (new or identical retry) or rejected (`invalid`, `unknown-type`,
  `actor-mismatch`, `id-conflict`, `too-large`). Pull returns up to 500 of the
  user's events after the cursor. The response is validated before sending.
- The route calls the shared `renewSession`. When the shared auth service extends
  the session, the cookie is set again.
- `erase(userId)` deletes a user's rows. No HTTP route exposes it yet.

## Client

### Local log

`event-store.ts` opens `droch-vigla-<userId>` with an `events` store (key
`event.id`, unique `serverSeq` index) and a `meta` store (device ID, HLC state,
cursor). `append` stamps drafts and writes them with the new HLC state in one
transaction. `applySync` writes acknowledgements, rejections, pulled events, the
merged HLC and the cursor in one transaction. A record is
`{ event, tags, serverSeq?, rejected? }`; `rejected` is derived from the server's
answer and removes the event from the projection.

The app keeps all records in a signal and re-projects in memory after each append
or sync. This is fast enough for the expected volume (about 15k events a year).

### Sync

`sync-model.ts` is a pure Model/Message/update machine with the statuses `idle`,
`syncing`, `backoff`, `offline`, `signed-out` and `outdated-client`. It
deduplicates triggers while a request runs, ignores stale completions by request
ID and backs off from 1 s up to 60 s. `sync-commands.ts` runs the push/pull loop
under `navigator.locks` (`vigla-sync-<userId>`) and validates every response.

Triggers: start, 1.5 s after the first unsynced append, `online`, the page becoming
visible, and every 60 s while visible. After a sync that changed data, a
`BroadcastChannel` tells this user's other tabs to re-read the log. A 401 keeps
local events and returns to sign-in with the shared expired-session message.

### Screens

The router has base `/vigla` and the routes `/`, `/training`, `/training/log`,
`/manage`, `/goal/:trackId` and `/test`. Coupled workflows use local models:
`test-day-model.ts` (steps, drafts, stopwatch, skip with reason, summary,
completion with a pending guard) and `sync-model.ts`. Forms build events through
the pure helpers in `forms.ts`. Sheets use native `<dialog>` elements.

`vigla.css` ports the dummy onto Drochsign under `.vigla`. Text stays in the full
theme foreground; a mixed line colour is used only for rules and tracks.

### Offline start

The shared account model takes the cached user. When the session check cannot
reach the server, Vigla opens signed in and offline. A reachable server that
answers "no session" clears the cache and shows sign-in. The first launch needs a
connection.

## PWA

- `public/manifest.webmanifest` has `id`, `start_url` and `scope` `/vigla/`,
  standalone display, 192 and 512 px icons and a maskable icon. The server serves
  `.webmanifest` as `application/manifest+json`.
- `tooling/build.ts` sets `VITE_BUILD_ID` for the whole build. After an app's Vite
  build, `tooling/service-worker.ts` bundles `appDefinition.serviceWorker` with
  esbuild into `dist/client/<app>/sw.js` and defines `serviceWorkerBuildId` and
  `serviceWorkerPrecache` (the built files without source maps or the worker).
- `sw.ts` precaches that list in `vigla-shell-<buildId>`, serves navigations under
  `/vigla/` from the cached `index.html` and other `/vigla/` files cache-first.
  `/api/*`, `/vigla/sw.js`, other paths, other origins and non-GET requests go to
  the network. Activation deletes older `vigla-shell-*` caches and claims clients.
- `register-sw.ts` registers `/vigla/sw.js` with scope `/vigla/` in production
  builds only. A waiting worker shows a "new version" banner; Reload sends
  `skip-waiting` and reloads on `controllerchange`.
- `navigator.storage.persist()` is requested after the first local append.

## Tests

- Domain: HLC, catalogue and upcasting, projection invariants (order permutations,
  last edit wins, void wins, concurrent goals, orphans, unknown events, protocol
  revisions), the lifecycle of every entity type, progress values.
- Server: idempotent push, ID conflicts, per-event rejection, paging, user
  isolation, guards, session renewal cookie, the update trigger and erasure.
- Client: sync model races and backoff, the sync loop and lock, test-day
  transitions, form event builders, chart geometry, formatting, and the service
  worker's install, activation, fetch and update handling against a fake scope.
  The build step is tested against a temporary build output.
- Browser (`e2e/vigla.spec.ts`, production stack): sign-in, presets, goals, a
  test day, offline reload through the worker, an offline correction that syncs on
  reconnect and appears on a second signed-in context at 320 px, no horizontal
  overflow, and `/vortoj/` not controlled by the worker. A second flow covers
  exercises and contributions, session logging, the week strip and distribution,
  rubric correction, retiring and voiding goals, voiding a result, recovery from a
  rejected session with local changes kept, and sign-out. The accessibility audit
  scans Vigla's entry and signed-in screens.
