# Vigla architecture

This document describes the implemented first release (plan phases 0–2 plus the
parts of phases 3 and 4 the dummy needs). The target design and remaining work
are in the [plan](plan.md). Settled rules are in [decisions](decisions.md).

## Package layout

`@repo/vigla` exports `./contracts`, `./domain` and `./server`.

| Folder           | Contents                                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/`    | Pure, browser-safe code: `hlc.ts`, `envelope.ts`, `events.ts` (catalogue, payload schemas, upcasters, `stampEvents`), `projection.ts`, `presets.ts`, `progress.ts`, `equipment.ts`, `training.ts`. |
| `src/contracts/` | `appDefinition` (with `serviceWorker`), sync limits, request and response schemas.                                                                                                                 |
| `src/server/`    | `schema.ts` (events and server log tables), `store.ts` (push, pull, log ID, erase), `index.ts` (`createRoutes`).                                                                                   |
| `src/client/`    | IndexedDB store, sync model and adapter, test-day model, form event builders, chart geometry, screens, `vigla.css`, `sw.ts` with its pure `sw-routes.ts`, and `register-sw.ts`.                    |
| `public/`        | `manifest.webmanifest` and icons.                                                                                                                                                                  |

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
  reported as `unknown` in the projection. The schemas take their bounds from the
  exported `limits` and `cadenceWeeks`, which the client forms use too.
  `stampEvents` throws `InvalidEventError` for a draft or envelope its schema
  rejects, so an invalid event cannot be created.
- **Projection.** `project(events)` sorts by HLC and folds. It never throws.
  Definitions use last edit wins by HLC; only the first `track.defined`,
  `metric.defined` or `exercise.defined` for an ID counts, later ones change nothing. A void always wins. A later `goal.set`
  retires the previous active goal on the same track as `replaced`. The latest
  skip or result decides a test-day entry. Events for unknown entities are kept as
  orphans. Permutation tests check that the arrival order does not matter.
- **Presets.** Seven metrics and tracks with deterministic `preset:` IDs and the
  fixed interleaved test order, plus 41 exercise presets (`preset:exercise-…`) with
  full or half goal links and their equipment. After each session's first sync the
  client appends `missingPresetEvents(projection)`: everything for an empty log,
  otherwise only presets the log lacks (not recreating archived or renamed ones,
  skipping exercise names the user already has, and seeding links only with a new
  exercise). It reads the stored log directly rather than the not yet flushed signal.
  Concurrent seeding collapses on the shared IDs.
- **Equipment.** Exercises carry an equipment requirement (all of the groups, one
  kind of each; `[]` is floor only). The projection holds the user's items, presets
  and the last `equipment.today-set` by HLC; removed items and presets are dropped
  from presets and the selection at the end of the fold. `equipment.ts` has the
  labels, `requirementText`, `fitsEquipment`, `todayEquipment` (only a selection
  made today applies) and `filterExercises` (no selection shows everything).
- **Training.** Exercises carry a unit (`reps` or `seconds`); a definition without
  one takes its preset's unit, else reps, and `exercise.unit-set` changes it. Sessions
  keep their focus goals (`focusTrackIds`, changed by `training.session-focus-set`)
  and each set its domain time. `training.ts` has `openSession` (the latest
  unfinished session by HLC, stale after 12 hours), `sessionEnd` (the finish, else
  the last set, else the start), `minutesBetween` and `exercisePicker` (focus goals
  and today's equipment unless "show all", grouped by goal in test order, full before
  half, recently trained first, then by name; other exercises last; a name search).
- **Progress.** `goalSummary`, `goalTable`, `schedule` (every N-th ISO week, 4 by
  default, from the week of the first completed test day; each cadence event, in
  HLC order, starts a grid segment from the week of its own date through its
  anchor week, and earlier weeks keep their grid; it returns the status for Today,
  every due week so far as done, missed or open, and which test day counts for
  which week; see the decisions), `cadenceAnchor` (the anchor week a change made
  today uses), `testDayStart` (whether a test day may start today, which the
  start form re-checks at submit time) and `trainingDistribution` (primary sets
  count 1, secondary 0.5; the UI calls them full and half). Everything takes `today`
  as an argument.

## Server

- One `events` table in `vigla.sqlite`, `server_seq` autoincrement, unique HLC `id`,
  raw payload JSON and a SHA-256 digest of the canonical event. A trigger aborts
  every `UPDATE`.
- A one-row `server_log` table holds a random log ID that the migration creates.
  When the row is missing, the store creates a new random ID on the next request
  (randomness injected; insert if absent, then read, so concurrent requests agree).
  A reset or new SQLite file gets a new log ID automatically. Vigla has no backup
  mechanism. To force all clients to re-push after a restore, delete the
  `server_log` row (`DELETE FROM server_log;`); the server creates a new ID on the
  next request. Devices then see the new log ID and upload all their events
  again. Without this step, devices keep their acknowledgements and never re-send
  the events the older copy lacks.
- `POST /api/vigla/sync`: no-store, 503 until ready, Origin check (403), body
  limit 512 KiB (413), session required (401), request schema (400), and 409 when
  `expectedUserId` is not the session user, before anything is pushed or pulled.
  Push and pull run in one transaction per request. Each pushed event is
  classified as acknowledged (new or identical retry) or rejected (`invalid`,
  `unknown-type`, `actor-mismatch`, `id-conflict`, `too-large` over 8 KiB of
  UTF-8). Pull returns up to 500 of the user's events after the cursor. Every
  response carries the `logId` and is validated before sending.
- The route calls the shared `renewSession`. When the shared auth service extends
  the session, the cookie is set again.
- `erase(userId)` deletes a user's rows. No HTTP route exposes it yet.

## Client

### Local log

`event-store.ts` opens `droch-vigla-<userId>` with an `events` store (key
`event.id`, unique `serverSeq` index) and a `meta` store (device ID, HLC state,
cursor, server log ID). `append` validates the drafts, stamps them, checks each
event's UTF-8 size and writes them with the new HLC state in one transaction; an
invalid event aborts it. `applySync` writes acknowledgements, final rejections,
pulled events, the merged HLC and the cursor in one transaction. `adoptLog`
stores a new server log ID and, when it replaces another, clears every
`serverSeq` and the cursor. A record is `{ event, tags, serverSeq?, rejected? }`;
`rejected` holds a final reason from the server and removes the event from the
projection. Such events are listed under "Not synced" in the sync sheet with readable
details from `sync-status.ts` (`refusedDetails`, which reads the payload leniently).
Until the user dismisses them (event IDs kept per user in `localStorage`), the sync
pill reads "N refused" (`syncLabel`) and the sheet summary (`syncSummary`) never says
that everything is synced.

The app keeps all records in a signal and re-projects in memory after each append
or sync. This is fast enough for the expected volume (about 15k events a year).

### Sync

`sync-model.ts` is a pure Model/Message/update machine with the statuses `idle`,
`syncing`, `backoff`, `offline`, `signed-out` and `outdated-client`. It
deduplicates triggers while a request runs, ignores stale completions by request
ID and backs off from 1 s up to 60 s. `sync-commands.ts` runs the push/pull loop
under `navigator.locks` (`vigla-sync-<userId>`) and validates every response.
Each request names the log's user. A 413 halves the push batch for the rest of
that sync, down to one event, which is then rejected as `too-large`. Retryable
rejections (`unknown-type`, `actor-mismatch`) stay pending and are held back for
the rest of the sync; `unknown-type` shows "The server is older than this app".
A changed log ID discards that answer, resets the device log's acknowledgements
and cursor, and pushes and pulls everything again.

Triggers: start, 1.5 s after the first unsynced append, `online`, the page becoming
visible, and every 60 s while visible. After a sync that changed data, a
`BroadcastChannel` tells this user's other tabs to re-read the log. A 401 keeps
local events and returns to sign-in with the shared expired-session message. A
409 does the same with a message asking to sign in as this log's user.

### Screens

The router has base `/vigla` and the routes `/`, `/training` (views Sessions,
Exercises and Distribution through `?view=`), `/training/log` (the live session),
`/training/log/past` (a past session at once), `/training/session/:sessionId` (one
session's sets), `/manage`, `/goal/:trackId` and `/test`. Coupled workflows use local models:
`test-day-model.ts` (steps, drafts, an explicit stopwatch or typed-time source, typed
or counted reps that start empty, skip with reason that moves on, summary that opens
any test, completion with a pending guard; Save stops a running stopwatch),
`session-model.ts` and `sync-model.ts`. The live session (`session.tsx`) reads the
running session from the projection at every dispatch; its model holds only the
focus picked before starting, the set being entered, the discard confirmation and
one pending append. Start, Save set, a focus change, Finish and Discard each append
at once; a double tap or a stale completion changes nothing, a failed append keeps
the entry, and Finish announces the length and returns to Training. After Save set
the entry stays open with the same exercise and load, and a `focus-amount` command
puts the cursor in the amount. Picking another exercise clears the load, and the
amount when the unit differs. `drafts.ts` keeps the set being entered and the test-day
drafts in `localStorage` per user (one slot each, naming the session or test day);
the models turn their state into a stored value and validate it with zod when it is
read back (`storedEntry`/`parseStoredEntry`, `storedDrafts`/`parseStoredDrafts`). The
test-day adapter scrolls to the top and focuses the heading when the step changes.
`SessionCard` (Start session and Log past session, or Continue) sits on Today and
above every Training view. History cards link to `session-detail.tsx`, which lists
each set with its time and opens the same set sheet as the live session. The
exercise picker and the set correction sheet (with a confirmed void) are in
`exercise-picker.tsx`; a past session's picker ignores today's equipment, and a
search lists how many matches the filters hide. Forms build events through the pure helpers in `forms.ts`, which
check the schema bounds. Every other save (goal, correction, void, exercise,
archive, cadence, session, starting a test day) goes through `save-model.ts`: one
append in flight per form, buttons disabled while saving, stale completions
ignored and failures shown as a toast; `save-action.ts` is its adapter. Today offers
"Start test day" only when `testDayStart` allows it, and the submit checks it again. The
goal page lists missed due weeks between its test days and marks extra test days
that do not count for a week. Manage
sets the test cadence (4–10 weeks) from this week on; earlier weeks keep theirs. Manage
also adds custom goals (then opens the goal sheet for the target), exercises with
full or half links (at least one) and equipment groups, the user's equipment items
and named equipment presets. Training's Exercises view has "Today I have…"
(`equipment.tsx`): preset and item toggles and Clear each append an
`equipment.today-set`, and the list shows how many exercises the filter hides. The
session screen shows the same selection before the first set and in a collapsible
section while running. Sheets use native `<dialog>` elements.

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

- Domain: HLC, catalogue and upcasting, refusing invalid drafts, projection
  invariants (order permutations, last edit wins, void wins, concurrent goals,
  orphans, unknown events, protocol revisions, repeated definitions), the
  lifecycle of every entity type, progress values and the week schedule (in-week,
  late after a missed week, several missed weeks, no early start, a second and a
  synced duplicate test day in one week, cadences 4–10, and cadence changes: past
  history kept, missed weeks on both sides of a change, a late test right after
  one, a test day in the change week, the latest change by HLC), the equipment
  filter (all of, one of, floor, clear, a selection from another day), removed
  items leaving presets and the selection, the last selection by HLC, exercise
  presets (unique, valid, every test movement linked fully, seeding only what an
  existing log lacks, a unit for each), units derived for definitions without one,
  the running session (any arrival order, stale after 12 hours, an older unfinished
  one after the latest is finished), session focus, and the exercise picker's
  filtering, grouping and order, search matches hidden by the filters and ignoring
  today's equipment.
- Server: idempotent push, ID conflicts, per-event rejection with byte sizes,
  paging, user isolation, 409 for another account's session, the log ID and its
  recreation after the row is deleted (also by two racing connections), guards,
  session renewal cookie, the update trigger and erasure.
- Client: live session transitions (start with focus, double taps, saving sets in the
  exercise's unit, the next set kept open with the same exercise and load, clearing
  the load and amount when the exercise changes, failed and stale completions,
  resuming after a reload with the stored entry of the same session only, a session
  ended elsewhere or left open, finishing with its length, finishing a stale session
  at its last set and dropping its unsaved set, discard), refused-event labels and
  readable details,
  past-session and set-correction builders, exercise, custom-goal and equipment form builders (at least one goal,
  requirement normalisation, score rubrics, weights only for kettlebells and
  dumbbells, custom goals planned only with an active goal), sync model races and backoff, the sync loop (413 halving, final and
  retryable rejections, log ID reset) and lock, test-day transitions including
  saving a running stopwatch, a typed time winning over a running stopwatch, typed
  reps that must be entered, a skip that moves on and stored drafts with a running
  stopwatch, the save model (double taps, stale completions),
  form event builders at the schema bounds, chart geometry, formatting, and the service
  worker's install, activation, fetch and update handling against a fake scope.
  The build step is tested against a temporary build output.
- Browser (`e2e/vigla.spec.ts`, production stack): sign-in, presets, goals, a
  test day, offline reload through the worker, an offline correction that syncs on
  reconnect and appears on a second signed-in context at 320 px, no horizontal
  overflow, and `/vortoj/` not controlled by the worker. A second flow covers
  exercises and contributions, a live session (started from Training, focus, picker,
  saved sets with the next set ready and focused, a refused set, a reload that keeps
  the typed set, changing the exercise, a corrected set, finish), voiding a set of
  the finished session from its detail view, a past session, the week strip and
  distribution, opening a test from the summary,
  rubric correction, retiring and voiding goals, voiding a result, recovery from a
  rejected session with local changes kept, and sign-out. A third flow at 320 px adds
  a custom duration goal with a target and a score goal without one, an exercise that
  needs a goal and equipment, equipment items and a preset, filters the Training
  exercise list with the preset and an item, clears it after a reload, and checks
  that a session started from Today, focused on the custom goal with the Park preset,
  offers no fitting exercise until a search shows the match outside the filters,
  records the timed exercise in seconds and keeps Save set above the tab bar after
  several sets, and that the test day covers only the custom goal with a target. The
  first flow also checks the focused heading of each test, a typed time that wins
  over a running stopwatch and survives a reload, and typed reps. The accessibility
  audit scans Vigla's entry and signed-in screens, the Exercises view, the session
  start, the exercise picker with hidden matches, a running session with its sections
  open, the session detail, the set sheet with the void confirmation, the
  past-session form, the test day with the stopwatch and with a typed time, and the
  equipment and exercise sheets.
