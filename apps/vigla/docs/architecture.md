# Vigla architecture

This document describes the implemented first release (plan phases 0–2 plus the
parts of phases 3 and 4 the dummy needs). The target design and remaining work
are in the [plan](plan.md). Settled rules are in [decisions](decisions.md).

## Package layout

`@repo/vigla` exports `./contracts`, `./domain` and `./server`.

| Folder           | Contents                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/`    | Pure, browser-safe code: `hlc.ts`, `envelope.ts`, `events.ts` (catalogue, payload schemas, upcasters, `stampEvents`), `projection.ts`, `presets.ts`, `progress.ts`, `equipment.ts`, `training.ts`.                                |
| `src/contracts/` | `appDefinition` (with `serviceWorker`), sync limits, request and response schemas.                                                                                                                                                |
| `src/server/`    | `schema.ts` (events and server log tables), `store.ts` (push, pull, log ID, erase), `index.ts` (`createRoutes`).                                                                                                                  |
| `src/client/`    | IndexedDB store, sync model and adapter, test-day model, form models and event builders, chart geometry, screens, `vigla.css`, `sw.ts` with its pure `sw-routes.ts`, and `register-sw.ts`. See [client modules](#client-modules). |
| `public/`        | `manifest.webmanifest` and icons.                                                                                                                                                                                                 |

The account flow comes from `@repo/shared/account`. Vigla passes its texts, a
cached user and a `rememberUser` callback; `last-user.ts` stores the last user with
the time it was remembered through `createAppStorage("vigla", localStorage)`.

## Domain

- **HLC IDs.** `"<13-digit wall ms>:<4-digit counter>:<deviceId>"` sorts as a
  string. `tick` advances local time and `receive` merges remote IDs. A counter
  overflow moves to the next millisecond.
- **Envelope.** `{ id, type, version, actorId, occurredAt, payload }`. `occurredAt`
  is the local ISO time with offset; its first ten characters are the local date.
  The schema refuses dates and times that do not exist, such as February 31.
- **Catalogue.** `readPayload` validates a payload with the schema for its version
  and upcasts it to the latest version. Unknown types or versions are kept raw and
  reported as `unknown` in the projection. The schemas take their bounds from the
  exported `limits` and `cadenceWeeks`, which the client forms use too.
  `stampEvents` throws `InvalidEventError` for a draft or envelope its schema
  rejects, so an invalid event cannot be created. `exercise.defined` is at version 2;
  its version 1 upcaster fills a missing unit from a frozen list of timed presets.
- **Golden examples.** `fixtures/` holds append-only example payloads for every
  `(type, version)` ever written and envelope variants (see
  [event format compatibility](decisions.md#event-format-compatibility)).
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
- **Training.** Exercises carry a unit (`reps` or `seconds`), which
  `exercise.unit-set` changes. Sessions
  keep their focus goals (`focusTrackIds`, changed by `training.session-focus-set`)
  and each set its domain time. A session discard removes the session and all its
  sets from the projection after folding, regardless of when they arrived.
  `training.ts` has `openSession` (the latest
  unfinished session by HLC, stale after 12 hours), `sessionEnd` (the finish, else
  the last set, else the start), `minutesBetween` and `exercisePicker` (focus goals
  and today's equipment unless "show all", grouped by goal in test order, full before
  half, recently trained first, then by name; up to five recent exercises first; each
  exercise once, under its first full goal, with its other shown goals; other
  exercises last; a name search ranked exact, then name prefix, then word prefix).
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
  mechanism. After a restore from an older copy, the cursor check below makes every
  device whose cursor the copy lacks push and pull everything again; no manual step
  is needed.
- `POST /api/vigla/sync`: no-store, 503 until ready, Origin check (403), body
  limit 512 KiB (413), session required (401), request schema (400), 409 when
  `expectedUserId` is not the session user, and 429 with `Retry-After` past 300
  requests per user and minute (`rate-limit.ts`, in memory), before anything is
  pushed or pulled. When the request's `cursorId` is not the user's event at
  `cursor` (a file restored from an older copy), the answer is `resetCursor` with
  nothing pushed or pulled. The push runs in one transaction; the pull reads
  afterwards, outside it. Each
  pushed event is classified as acknowledged (new or identical retry) or rejected
  (`invalid`, `unknown-type`, `actor-mismatch`, `id-conflict`, `too-large` over 8
  KiB of UTF-8, `clock-ahead` for an HLC wall more than 24 hours ahead of server
  time, `quota` past 200,000 stored events of the user). Pull returns up to 500 of the user's events after the cursor; a stored
  row that no longer parses is skipped and logged rather than failing the response.
  Log lines for refused pushes (counted by reason), unreadable rows and skewed clocks
  name the client `build` sent with the request. Clients can
  request accepted copies for ID conflicts. These copies belong to the same user
  and travel outside the pull page, without advancing the cursor. Every response
  carries the `logId` and is validated before sending.
- The route calls the shared `renewSession`. When the shared auth service extends
  the session, the cookie is set again.
- `erase(userId)` deletes a user's rows. No HTTP route exposes it yet.

## Client

### Local log

`event-store.ts` opens `droch-vigla-<userId>` with an `events` store (key
`event.id`, unique `serverSeq` index), a `meta` store (device ID, HLC state,
cursor, server log ID), and a `conflicts` archive for displaced local envelopes. `append` validates the drafts, stamps them, checks each
event's UTF-8 size and writes them with the new HLC state in one transaction; an
invalid event aborts it. `applySync` writes acknowledgements, final rejections,
pulled events, the merged HLC and the cursor in one transaction; a remote HLC
more than a day ahead does not move the local clock, and a sequence number another
record still holds clears that record's stale acknowledgement. `position` returns
the cursor and the ID of the event at it for the restore check. `adoptLog`
stores a new server log ID and, when it replaces another, clears every
`serverSeq` and the cursor. A record is `{ event, tags, serverSeq?, rejected? }`;
`rejected` holds a final reason from the server and removes the event from the
projection. Such events are listed under "Not synced" in the sync sheet with readable
details from `sync-status.ts` (`refusedDetails`, which reads the payload leniently)
and the changes hidden because it is missing (`hiddenDependents`: the projection's
orphans that reference an entity it created, followed transitively, summarised by
`hiddenDependentsText`).
Until the user dismisses them (event IDs kept per user in `localStorage`), the sync
pill reads "N refused" (`syncLabel`) and the sheet summary (`syncSummary`) never says
that everything is synced.

The app keeps all records in a signal. IndexedDB advances the local log revision
in the same transaction as record changes. After a sync attempt, including a
partial failure, the app checks that revision and reads and replays the log only
if it changed. Cross-tab notifications also refresh records written by older
builds. Selecting pending uploads still scans the event store.

### Sync

`sync-model.ts` is a pure Model/Message/update machine with the statuses `opening`,
`idle`, `syncing`, `backoff`, `offline`, `signed-out` and `outdated-client`. While
the device log opens, triggers such as `online` or a visible page are ignored; the
adapter sends `store-opened` once IndexedDB is open, which starts the first sync. It
deduplicates triggers while a request runs, ignores stale completions by request
ID and backs off from 1 s up to 60 s. `sync-commands.ts` runs the push/pull loop
under `navigator.locks` (`vigla-sync-<userId>`) and validates every response.
Each request names the log's user and the event at its cursor. A 413 halves the
push batch for the rest of that sync, down to one event, which is then rejected as
`too-large`. Retryable rejections (`unknown-type`, `actor-mismatch`, `clock-ahead`,
`quota`) stay pending and are held back for the rest of the sync; the model keeps
the reasons (`waiting`) for the sync sheet. A 429 backs off at least for its
`Retry-After`; a network error or a body that breaks off after a 200 backs off and
retries; only a parsed body that fails the schema is `outdated-client`. A changed
log ID or `resetCursor` discards that answer, resets the device log's
acknowledgements and cursor, and pushes and pulls everything again. The device installs the
accepted envelope and archives a different local envelope with the same ID in
the same transaction. After catching up, it retries independent sets with fresh
IDs. The archive marks each attempt so a reload or another tab cannot retry it
twice. See [conflict recovery](decisions.md#sync-conflicts) for the replay rules.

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
any test and gets it back after Save or Cancel, completion with a pending guard; Save
stops a running stopwatch, and a stored result reads as a typed value),
`session-model.ts`, `past-session-model.ts` and `sync-model.ts`. `/test?day=…&test=…`
opens one test of any test day, also a completed one, to enter a refused result
again; the sync sheet links there from the refused entry. The live session (`live-session.tsx`) reads the
running session from the projection at every dispatch; its model holds only the
focus picked before starting, the set being entered (with the load it was opened
with and an optional stopwatch), one open question (cancel the set, finish with a
half-entered set, discard the session) and one pending append. Start, Save set, a
focus change, Finish and Discard each append at once; a double tap or a stale
completion changes nothing, and Finish announces the length and returns to Training.
Save set opens the next entry (same exercise and load) at once and keeps the sent
set apart (`submitted`, with its set ID) until the append is stored; a failure puts
it back into an untouched entry or keeps it for Save it again / Discard. Every change
of the entry or the sent set emits a `persist-draft` command before any append, which
the adapter writes to `localStorage`, and `init` drops a stored sent set whose ID the
log already has; its `focus-amount` command renders with `flush()`
and focuses the amount inside the tap, so iOS keeps the keyboard. Changing a chosen
exercise clears the entry (`withExercise` in `set-events.ts`, also used by past-session
rows). A stale session's screen can save the typed set and finish at the last set.
`stopwatch.ts` holds the stopwatch shared with the test day. The past-session form
(`past-session-model.ts`) and the test-day drafts are kept like the set entry; a
test-day draft names the result version it was opened from; a `refresh` on every
projection change makes untouched drafts follow the log, and an edited draft over a
changed result (`isStale`) blocks Save until Keep mine or Take theirs. `drafts.ts` keeps the set being entered and the test-day
drafts in `localStorage` per user (one slot each, naming the session or test day;
the set slot holds a list of entries per session, `keepEntry`/`parseStoredEntries`);
the models turn their state into a stored value and validate it with zod when it is
read back (`storedEntry`/`parseStoredEntry`, `storedDrafts`/`parseStoredDrafts`). The
test-day adapter scrolls to the top and focuses the heading when the test day opens
and when the step changes.
`SessionCard` (Start session and Log past session, or Continue) sits on Today and
above every Training view. History cards link to `session-detail.tsx`, which lists
each set with its time and opens the same set sheet as the live session; a finished
session takes a forgotten set there, logged at its finish (`addedSetEvents`). Training
lists twelve sessions per page with "Show older sessions" (`session-list.ts`). The
exercise picker and the set correction sheet (with a confirmed void) are in
`exercise-picker.tsx`; a past session's picker ignores today's equipment, and a
search lists how many matches the filters hide. Forms build events through the pure builders in the `*-events.ts` module of their
feature, which check the schema bounds. Every other save (goal, correction, void, exercise,
archive, cadence, session, starting a test day) goes through `save-model.ts`: one
append in flight per form, buttons disabled while saving, stale completions
ignored and failures shown as a toast; `save-action.ts` is its adapter. Today offers
"Start test day…" (confirmed with "Start now") only when `testDayStart` allows it,
and the submit checks it again; an open test day comes first, with Continue and a
confirmed Discard (`testDayDiscardEvents`). Progress (`goalTable`, `trackSummary`,
`resultChange`) uses `countedTestDays` only, and `change.tsx` renders the shared
`Change`. The goal page lists missed due weeks between its test days, labels extra
and in-progress days (`testDayStanding`), links each date to its test day, shows a
per-criterion table for score goals and keeps its headline after the target
retires; its Back returns through the history when the app opened it. Training's
week strip pages through weeks, links test days and lists past test days. Manage
sets the test cadence (4–10 weeks) from this week on; earlier weeks keep theirs. Manage
also adds custom goals (then opens the goal sheet for the target), lists retired
targets and archived goals, and holds the user's equipment items and named
equipment presets. Training's Exercises view lists exercises (rows open the
exercise sheet, with full or half links and equipment requirements; archived ones
can be restored) and has "Today I have…"
(`equipment.tsx`): preset, item and Floor only toggles and Clear each append an
`equipment.today-set`, and the list shows how many exercises the filter hides. The
session screen shows focus and the same selection open above the set entry before
the first saved set, then together in one collapsible "Focus: … · …" line of the
session status; the first saved set scrolls the screen back to the top. Sheets use
native `<dialog>` elements with a header Close; forms report unsaved changes through
`useSheetChanges` (a context of `Sheet` in `chrome.tsx`), and closing then asks first.

`vigla.css` ports the dummy onto Drochsign under `.vigla`. Text stays in the full
theme foreground; a mixed line colour is used only for rules and tracks.

### Client modules

One file per screen or sheet; coupled form state lives in a feature-local
`*-model.ts` (Model, Message, pure `update`) with transition tests, and events are
built by the pure `*-events.ts` builders of the feature.

| Feature          | Files                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Shell            | `index.tsx`, `app.tsx` (routes, sync adapter), `chrome.tsx` (`Screen`, `Sheet`, sync sheet), `context.ts`, `format.ts`, `change.tsx`   |
| Today            | `today.tsx`, `session-card.tsx`                                                                                                        |
| Live session     | `live-session.tsx`, `session-model.ts`, `set-stopwatch.tsx`, `stopwatch.ts`, `drafts.ts`, `effort.ts`                                  |
| Past session     | `past-session.tsx`, `past-session-model.ts`, `session-detail.tsx`                                                                      |
| Sets             | `set-events.ts` (set, added-set, correction and past-session builders), `exercise-picker.tsx` (picker, set fields and set sheet)       |
| Exercises        | `exercise-sheet.tsx`, `exercise-form-model.ts`, `exercise-events.ts`, `training.tsx`                                                   |
| Equipment        | `equipment.tsx`, `equipment-events.ts`                                                                                                 |
| Goals            | `goal.tsx` (goal page), `goal-chart.tsx`, `goal-sheet.tsx`, `goal-form-model.ts`, `new-goal-sheet.tsx`, `goal-events.ts`, `manage.tsx` |
| Results          | `correct-sheet.tsx`, `result-events.ts`                                                                                                |
| Test day         | `test-day.tsx`, `test-day-inputs.tsx`, `test-day-summary.tsx`, `test-day-model.ts`, `test-day-events.ts` (start, discard, cadence)     |
| Saving           | `save-model.ts`, `save-action.ts`, `form-check.ts` (`Checked`, number parsing)                                                         |
| Sync and storage | `event-store.ts`, `sync-model.ts`, `sync-commands.ts`, `sync-status.ts`, `session-list.ts`, `chart.ts`                                 |
| Offline          | `sw.ts`, `sw-routes.ts`, `register-sw.ts`                                                                                              |

The goal and exercise forms keep the log's version of what they edit next to the
typed fields. Each projection sends it to `update`, which replaces only the fields
the log changed (a sync or the form's own save), so unsaved changes are derived
purely. Their submit commands run through the form's save action.

### Offline start

The shared account model takes the cached user. When the session check cannot
reach the server, Vigla opens signed in and offline. A reachable server that
answers "no session" clears the cache and shows sign-in. The first launch needs a
connection.

A sign-out in any app on the origin writes `droch:auth:signed-out` (shared
`announceSignOut`). An Account given a cached user listens for it as a `storage`
event and expires the session in open tabs; `readLastUser` ignores and removes a
user remembered before the last sign-out. Manage's **Sign out and remove this
device's data** runs `remove-data-model.ts`: it refuses while `pending` is above
zero or the session is not confirmed online, signs out through the account
controls (`signOut` resolves whether it succeeded), and only then
`removeDeviceData` deletes `droch-vigla-<userId>` and the user's draft and
refused-seen keys. Open connections close on `versionchange`, so other tabs do not
block the deletion.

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
  builds only. A waiting worker shows a "new version" banner. `controllerchange` is
  tracked for the whole life of the registration (`createUpdateOffer`): when the
  offered worker already controls the page or is active (another tab let it take
  over), Reload reloads at once; otherwise it sends `skip-waiting` and reloads on
  `controllerchange`, or with a plain reload after 3 s.
- `navigator.storage.persist()` is requested after the first local append.

## Tests

- Golden stored events: every `(type, version)` has examples, every enum value
  appears, each example reads and upcasts to the latest version, projects without
  unknown events, fits the size limit and is accepted by the server as a push; a
  corrupt stored row is skipped on pull.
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
  existing log lacks, a unit for each), version 1 definitions without a unit,
  the running session (any arrival order, stale after 12 hours, an older unfinished
  one after the latest is finished), session focus, and the exercise picker's
  filtering, grouping and order, search matches hidden by the filters and ignoring
  today's equipment.
- Server: idempotent push, ID conflicts, per-event rejection with byte sizes,
  paging, user isolation, 409 for another account's session, the log ID and its
  recreation after the row is deleted (also by two racing connections), a restore
  from an older copy of the same file with a previously synced device, events more
  than a day ahead, the per-user event cap and request limit, guards,
  session renewal cookie, the update trigger and erasure.
- Client: sync triggers that fire before the device log opens, live session transitions (start with focus, double taps, saving sets in the
  exercise's unit, the next set opened at once with the same exercise and load and
  focused in the same tap, clearing everything typed when the exercise changes,
  failed and stale completions, Cancel asking only after real input, the set
  stopwatch filling untyped seconds, resuming after a reload with the stored entry of
  the same session only, a sent set kept on the device until stored and restored or
  dropped after a reload by its set ID, a failed set kept apart from typed input, a session ended elsewhere or left open, finishing with its
  length, asking about a half-entered set and saving or discarding it, finishing a
  stale session at its last set with or without its typed set, discard), the
  past-session form (restore after a reload, exercise change), session paging,
  refused-event labels, readable details with rubric scores and the link back to the
  test, adding a set to a finished session,
  past-session and set-correction builders, the exercise and goal form models (fields
  following only the log's changes, unsaved-change detection, equipment requirement
  keys, score target clamping, confirmed retire, delete and archive steps), exercise,
  custom-goal and equipment form builders (at least one goal,
  requirement normalisation, score rubrics, weights only for kettlebells and
  dumbbells, custom goals planned only with an active goal), sync model races and backoff (also after 429), the sync loop (413 halving, final and
  retryable rejections, log ID reset, `resetCursor`, 429, a body that breaks off) and lock, test-day transitions including
  saving a running stopwatch, a typed time winning over a running stopwatch, the
  Enter-time prefill following the stopwatch until a time is typed, typed reps that
  must be entered, a skip that moves on, a test opened from the summary returning
  there, a refused test opened on a completed day, stored drafts with a running
  stopwatch, an untouched review that cannot undo a synced correction, and an edit over a
  changed result asking Keep mine or Take theirs (also after a reload), the save model (double taps, stale completions),
  form event builders at the schema bounds, the effort mapping to and from RPE for
  every stored value, chart geometry, formatting, the service
  worker's install, activation, fetch and update handling against a fake scope, and
  the update offer (takeover, a worker another tab activated, the 3 s fallback).
  The build step is tested against a temporary build output.
- Device log (`event-store.test.ts`, IndexedDB through `fake-indexeddb`): the HLC
  state written with the events and an append aborted whole by an invalid or
  oversized event, a sync round's acknowledgements, pulled events, cursor and merged
  clock, a far-ahead pulled HLC ignored, an ID conflict archived with the accepted
  event installed, a reused sequence number clearing the stale acknowledgement,
  `adoptLog` forgetting acknowledgements only for a replaced log, and a conflicted
  set replayed once under a recovery ID.
- Convergence (`apps/vigla/test/convergence.test.ts`): two devices with their own
  IndexedDB sync offline edits through the real route on a temporary SQLite file
  and end with the same projection.
- Browser (`e2e/vigla.spec.ts`, production stack): sign-in, presets, goals, a
  test day, offline reload through the worker, an offline correction that syncs on
  reconnect and appears on a second signed-in context at 320 px, no horizontal
  overflow, and `/vortoj/` not controlled by the worker. A second flow covers
  exercises and contributions, a live session (started from Training, focus, picker,
  saved sets with the next set ready and focused, a refused set, a reload that keeps
  the typed set, Cancel asking first, the Recent group, changing the exercise
  (cleared and focused), the set stopwatch, the reps-left and effort buttons in the
  More fold (tap again to clear, compact again for the next set, opened by a restored
  draft and by a corrected set with an effort), a corrected set, Finish asking about a
  half-entered set), voiding a set of the finished session from its detail view and
  adding a forgotten one, a past session that survives a reload with a ranked search,
  the week strip and distribution, a stopwatch result reopened from the summary as a
  typed time, Save & back to summary, an edit of a recorded test kept over a reload
  and dropped by Cancel,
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
  open, the open More fold with an effort chosen, the session detail, the set sheet with the void confirmation, the
  past-session form, the test day with the stopwatch and with a typed time, a test
  reopened from the summary, the set stopwatch, the finish question, adding a set to
  a finished session, and the equipment and exercise sheets.
