# Vigla plan

The settled rules are in [decisions](decisions.md). This document describes the
target design and the order of work. The implemented state is described in
[architecture](architecture.md); see [status](#7-phases-and-status) for what is
done and what remains.

## 1. Domain model

| Concept          | Meaning                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metric           | A movement family for display, e.g. "Push-up" or "Deep squat hold".                                                                                                                                                                                                                                                       |
| Track            | One measurable thing: metric, variant, test protocol, kind and unit, e.g. `push-up / standard` or `push-up / incline 40 cm`. Results and goals point at a track, so variants are tracks from the start. The protocol has a revision; results remember the revision they used.                                             |
| Track kind       | `reps` (integer), `duration` (seconds, 0.1 s steps) or `score` (rubric). A `direction` field exists; all initial tracks are "higher is better".                                                                                                                                                                           |
| Rubric           | For `score` tracks only. Deep-squat form: heels down, hip below knee, neutral spine, knees over toes, relaxed for 10 s; each 0–2, total 0–10.                                                                                                                                                                             |
| Goal             | `trackId`, `target`, optional `targetDate` and baseline result, entered in the goal editor; the first test day is the baseline. One active goal per track; reached or abandoned goals are retired, mistyped ones voided. A variant is its own track with its own goal.                                                    |
| Exercise         | Something trained, e.g. "Scapular pull-ups". No measurement of its own. Its sets record reps or seconds. Needs equipment: all of several groups, one kind of each; `[]` is floor only. Pays onto at least one goal.                                                                                                       |
| Contribution     | `(exerciseId, trackId)` → `primary` or `secondary`, shown as full and half. The "pays onto a goal" relation, many-to-many.                                                                                                                                                                                                |
| Equipment        | The user's own items (kind, name, optional weight for kettlebells and dumbbells), named presets of them, and the day's "today I have…" selection that filters the exercise list.                                                                                                                                          |
| Training session | Logged live: started, sets saved one by one, finished; or backfilled at once. Optional focus goals. Sets: exercise, reps or seconds (the exercise's unit), optional extra load in kg (negative for assistance), optional effort (reps left or an effort word, stored as RPE 1–10) and optional note. Never a test result. |
| Test day         | Test of all active goals in a fixed order. Each goal is recorded or explicitly skipped. Results exist only on test days.                                                                                                                                                                                                  |
| Schedule         | Every N-th ISO week (4–10, default 4). A cadence change applies from its own week; earlier weeks keep their grid. One test day counts per due week; no early tests; a late one counts for the most recent missed week only. Drives "test week".                                                                           |

Initial tracks, as presets with deterministic IDs such as `preset:push-up-standard`:

- deep squat form (score)
- deep squat hold (duration)
- max hang (duration)
- max push-ups (reps)
- max bodyweight squats (reps)
- max pull-ups (reps)
- horse stance hold (duration)

Presets are emitted as events after the first sign-in finds an empty log. If two
devices seed at the same time, the shared IDs collapse in the projection.

Fixed test order, alternating lower and upper body: squat form, max hang, deep
squat hold, pull-ups, horse stance, push-ups, bodyweight squats. Duration tests use
a built-in stopwatch.

## 2. Event catalogue

Event types are past-tense facts named `area.fact`. A type is never renamed or
removed. Payload schemas live in `src/domain/events.ts`, one entry per
`(type, version)`.

**Definitions** (last edit by HLC wins, per field):

- `metric.defined`, `metric.renamed`, `metric.archived`
- `track.defined {trackId, metricId, variant, kind, unit, direction, protocol, rubric?}`
- `track.protocol-revised {trackId, protocol, rubric?}` increments the revision
- `track.archived`
- `goal.set {goalId, trackId, target, targetDate?, baselineResultId?}`,
  `goal.target-changed`, `goal.retired {goalId, reason}`, `goal.voided {goalId}`
- `exercise.defined {exerciseId, name, notes?, equipment, unit}` (version 2; version 1
  had an optional unit, upcast to the timed presets of that time, else reps),
  `exercise.renamed`, `exercise.archived`, `exercise.restored`,
  `exercise.equipment-set {exerciseId, equipment}`, `exercise.unit-set {exerciseId, unit}`
  (`reps` or `seconds`)
- `equipment.added {equipmentId, kind, name, loadKg?}`, `equipment.changed {equipmentId, name, loadKg?}`,
  `equipment.removed`, `equipment.preset-defined {presetId, name, equipmentIds}`,
  `equipment.preset-changed`, `equipment.preset-removed`,
  `equipment.today-set {equipmentIds, presetId?, floorOnly?}` (Floor only has no items)
- `exercise.contribution-set {exerciseId, trackId, weight}` and
  `exercise.contribution-removed`, last edit wins per `(exerciseId, trackId)`
- `schedule.test-cadence-set {everyWeeks, anchorWeek}` (4–10 weeks; the anchor is a
  Monday and a due week of the new grid, which applies from the event's week on)

**Testing:**

- `test.day-started {testDayId, plannedTrackIds}`
- `test.result-recorded {resultId, trackId, testDayId, value, attempts?, protocolRevision, rubricScores?, notes?}`
- `test.goal-skipped {testDayId, trackId, reason}`
- `test.day-completed {testDayId}`
- `test.day-discarded {testDayId}` (an unfinished day; wins in any order)

**Training:**

- `training.session-started {sessionId, focusTrackIds?, timeUnknown?}`, written when
  the session starts (or at once with its sets for a past session; `timeUnknown`
  when no start time was given)
- `training.session-focus-set {sessionId, focusTrackIds}`, last edit wins
- `training.set-logged {setId, sessionId, exerciseId, reps | seconds, loadKg?, rpe?, note?}`,
  written when the set is saved
- `training.session-finished {sessionId, notes?}`; a session left open for more than
  12 hours is offered Finish at its last set or Discard, and counts as ended at
  its last set until then
- `training.session-discarded {sessionId}` removes the session and all its sets
  from the projection, regardless of event order

**Corrections** target entity IDs, not event IDs:

- `test.result-corrected {resultId, …}`, `test.result-voided {resultId, reason?}`
- `training.set-corrected {setId, …}`, `training.set-voided {setId}`

Corrections resolve by last edit wins; a void always wins. The UI marks edited
entries and can show their history.

Expected volume is about 30–60 events per workout, roughly 10–15k per year. Full
replay on startup is therefore fine.

## 3. Progress display

Vigla shows information per goal and leaves the evaluation to the user. There is
no combined score, verdict or "on track" judgement for now. The derived values are
pure code in `src/domain/progress.ts`, taking the projection state and `today` as
inputs, so a balance score can be added later without new events.

- **Per goal:** baseline, latest result, previous result, change since the
  previous test day in native units, target and target date. A skipped goal
  shows the skip reason.
- **Charts:** a line per track across test days, with the target as a reference
  line and protocol-revision breaks marked. Tracks of the same metric family are
  grouped, without converting between variants. Colour is never the only signal.
- **Training distribution:** sets per goal over the last 28 days, counting primary
  contributions fully and secondary ones half, shown as a chart without warnings.
- **Schedule:** the test week this week, the week it is overdue since, or the
  next test week (then without a start button); missed due weeks in the goal
  history.

## 4. Local-first client and sync

### Storage

- IndexedDB database `droch-vigla-<userId>`, one per user, without a library.
- `events` store: record `{ event, tags, serverSeq? }`, key `event.id`, indexes on
  `serverSeq` and, later, a `multiEntry` index on `tags`.
- `meta` store: device ID, HLC state, pull cursor, server log ID, local log revision.
- `conflicts` store: displaced local events and their recovery status.
- Appending is one readwrite transaction that advances the HLC and writes the
  event, which also serialises writes across tabs.
- Request `navigator.storage.persist()` after the first entry. Small UI preferences
  use `createAppStorage("vigla", localStorage)`.

### Projection

`src/domain/projection.ts` folds events sorted by HLC into the read model. It never
throws; events for unknown or archived entities are kept as orphans. When an
event arrives with an HLC older than the newest applied one, the client replays
from scratch. Snapshots are added only if a measured cold replay exceeds about
100 ms. Older clients keep unknown types or versions raw, show "update the app"
and keep syncing.

### Sync protocol

`POST /api/vigla/sync` is the only domain endpoint. It requires the session cookie
and the Origin check; the body is limited to 512 KiB.

```ts
type SyncRequest = {
  expectedUserId: string; // the device log's user; another session user gets 409
  cursor: number; // last serverSeq seen, 0 = from start
  push: Envelope[]; // pending events, at most 200, HLC order
  build: string;
  recoverConflicts?: true; // return same-account winners for conflicting pushes
  cursorId?: Hlc; // the device's event at `cursor`, to notice a restored file
};

type SyncResponse = {
  logId: string; // the server log's identity; a change means reset or restored
  acknowledged: { id: Hlc; serverSeq: number }[];
  rejected: {
    id: Hlc;
    reason:
      | "invalid"
      | "unknown-type"
      | "actor-mismatch"
      | "id-conflict"
      | "too-large"
      | "clock-ahead"
      | "quota";
  }[];
  events: StoredEvent[]; // serverSeq > cursor, at most 500, including own events
  conflicts?: StoredEvent[]; // requested conflict winners, independent of cursor
  cursor: number;
  hasMore: boolean;
  serverTime: number;
  resetCursor?: true; // the server lacks the event at `cursorId`: start over
};
```

- **Push:** one SQLite transaction. Validate envelope and payload against the
  shared catalogue, require `actorId` to equal the session user and check sizes.
  An existing `id` with the same digest counts as acknowledged, which makes
  retries idempotent. A different digest is `id-conflict`.
- **Pull:** after the push, page until `hasMore` is false. The client stores the
  pulled events and the new cursor in one IndexedDB transaction.
- **Rejected events:** `invalid`, `too-large` and `id-conflict` are final for
  the original envelope. For a conflict, the device installs the accepted copy
  and can replay an independent set under a fresh ID. Changes that could not be
  recovered are listed under "Not synced". See
  [conflict recovery](decisions.md#sync-conflicts). `unknown-type` (an older server),
  `actor-mismatch`, `clock-ahead` (more than a day ahead of server time) and `quota`
  (the user's server log is full) stay pending and are retried.
- **Account mismatch:** a 409 keeps the pending events and asks to sign in as the
  log's user.
- **Oversized pushes:** a 413 halves the batch down to one event; a single event
  still too large is rejected as `too-large`.
- **Server reset:** a changed `logId` makes the device forget its acknowledgements
  and cursor and push and pull everything again. The server creates a new `logId`
  when its row is missing. A file restored from an older copy keeps its `logId`;
  the `cursorId` check answers `resetCursor`, which has the same effect.
- **Limits:** 200,000 stored events and 300 sync requests a minute per user; 429
  carries `Retry-After`.
- **When:** on start, 1.5 s after an append, on `online`, when the page becomes
  visible and every 60 s while visible. One tab syncs at a time through
  `navigator.locks`; a `BroadcastChannel` tells other tabs to re-read.
- **Sync model** (`client/sync-model.ts`, Model/Message/update): `opening`, `idle`,
  `syncing{requestId}`, `backoff{attempt, retryAt}`, `offline`, `signed-out`,
  `outdated-client`. A 401 keeps the pending events and asks to sign in. Late
  responses for an old request ID are ignored, and requests are aborted on
  cleanup.
- No server-sent events in the first version.

### Privacy

Fitness results may count as health data. No third parties and no analytics. Each
user's data is isolated by `actorId` on the server and by database name on the
client. There is no export for now; the server is the backup. Erasure deletes the
user's rows. Free-text notes are limited to 1000 characters. Same-origin sibling
apps could technically read Vigla's IndexedDB and caches; this is the accepted
shared-origin trade-off.

## 5. PWA on the shared origin

- **Manifest:** `apps/vigla/public/manifest.webmanifest`, served at
  `/vigla/manifest.webmanifest`, with `id`, `start_url` and `scope` set to
  `/vigla/`, `display: "standalone"`, and 192 px, 512 px and maskable icons.
  `server/src/frontend/index.ts` needs a `.webmanifest` content type
  (`application/manifest+json`).
- **Service worker:** `/vigla/sw.js`, so its scope is `/vigla/` without an extra
  header. It stays outside `/assets/`, which gets immutable caching.
- **Caching:** cache names start with `vigla-shell-<buildId>`; activation deletes
  only old `vigla-*` caches. Navigations under `/vigla/` get the cached
  `index.html`; `/vigla/assets/*` is cache-first. `/api/*` and sibling apps are
  never intercepted or cached.
- **Updates:** a new worker waits; the app offers "new version, reload", then
  `skipWaiting` and reload (at once when another tab already activated it, else on
  `controllerchange` or after 3 s).
- **Build:** an optional `serviceWorker` field on the app definition. After the
  Vite build, `tooling/build.ts` bundles it with esbuild into one `sw.js` and
  injects the precache list and build ID. No Workbox or `vite-plugin-pwa`.
- **TypeScript:** `sw.ts` declares the few service-worker types it uses, because
  mixing the `webworker` lib into the DOM program causes duplicate declarations.
- **Development:** register the worker only in production builds and test it with
  `pnpm test:stack`. Each worktree runs on its own port, so workers and IndexedDB
  stay isolated per worktree.
- **Auth:** the session cookie has path `/api` and reaches `/api/vigla/sync`.
  Offline, the app opens with the last known user, unless any app on the origin
  signed out since it was remembered. The first launch needs to be online. Vigla's sync route renews the shared session when less than half of its
  30-day lifetime remains (see decisions); the other apps keep fixed sessions.

## 6. Repository integration

| Location                       | Change                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/vigla/package.json`      | `@repo/vigla`, exports `./contracts`, `./domain` and `./server`, as in Vortoj.                                                             |
| `apps/vigla/index.html`        | Manifest link, `theme-color`, `apple-touch-icon`.                                                                                          |
| `apps/vigla/public/`           | Manifest and icons.                                                                                                                        |
| `src/contracts/`               | `appDefinition` (`id: "vigla"`, title, theme, service worker), sync request and response schemas.                                          |
| `src/domain/`                  | `envelope.ts`, `hlc.ts`, `events.ts`, `projection.ts`, `progress.ts`, `presets.ts`, tests.                                                 |
| `src/server/`                  | `schema.ts`, `store.ts` (append and pull with injected time), `index.ts` (`createRoutes`, guard as in Vortoj), tests.                      |
| `src/client/`                  | `event-store.ts`, sync, test-day, training, goals and dashboard models with command adapters and tests, `sw.ts`, `register-sw.ts`, styles. |
| `server/src/registry/index.ts` | Register Vigla with `createRoutes`; extend `ApplicationOptions`. The database definition follows automatically.                            |
| `server/package.json`          | `"@repo/vigla": "workspace:*"`.                                                                                                            |
| `server/src/frontend/index.ts` | `.webmanifest` content type.                                                                                                               |
| `tooling/build.ts`             | Optional service-worker build step.                                                                                                        |
| `migrations/vigla/`            | Generated with `pnpm db:generate vigla`, plus the immutability trigger.                                                                    |
| `e2e/vigla.spec.ts`            | Browser flows, see below.                                                                                                                  |

The shared account flow now lives in the browser-safe `shared/src/account/` module
(`@repo/shared/account`), covered by the boundary rules and tests. Vortoj and
Vigla use it; Kunludo still has its own copy.

Server table, one per app file as usual:

```ts
export const events = sqliteTable(
  "events",
  {
    serverSeq: integer("server_seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(), // HLC
    actorId: text("actor_id").notNull(),
    type: text("type").notNull(),
    version: integer("version").notNull(),
    occurredAt: text("occurred_at").notNull(),
    payload: text("payload").notNull(), // raw JSON as received
    digest: text("digest").notNull(),
    receivedAt: integer("received_at").notNull(),
  },
  (t) => [index("events_actor_seq").on(t.actorId, t.serverSeq)],
);
```

Pull reads `WHERE actor_id = ? AND server_seq > ? ORDER BY server_seq LIMIT 500`.
SQLite's single writer means no commit becomes visible behind a cursor already
read. `AUTOINCREMENT` keeps sequence numbers from being reused after erasure.

### Tests

- **Domain:** shuffled arrival of the same events gives an identical projection;
  last edit wins and void wins; upcaster chains; unknown events; orphans; HLC tick,
  receive and uniqueness; per-goal changes and the training distribution at the
  edges (skipped goal, no previous test, variant groups, secondary contributions).
- **Auth:** session renewal extends only sessions past half their lifetime,
  sets the cookie again, and never revives an expired session; other apps'
  lookups do not renew.
- **Server:** idempotent re-push; same ID with a different body; actor mismatch;
  unknown type or newer version; cursor paging; isolation between users; 401,
  403 (Origin), 413 and not-ready responses; the update trigger; erasure.
- **Client:** HLC state and event written in one transaction; stale sync
  responses; 401 keeps pending events; backoff; duplicate triggers; cleanup.
- **E2E** (offline parts against `pnpm test:stack`): sign in with `9999`, seed
  presets, record a test day; go offline, reload through the worker, correct a
  result; reconnect and sync; a second browser context sees the corrected value;
  phone widths of 375 and 320 px; `/vortoj/` is not controlled by Vigla's worker.

## 7. Phases and status

0. **Preparation.** Move the account flow into a shared module; add session
   renewal to the shared auth service.
1. **Core.** App skeleton and registration; envelope, HLC, catalogue for metrics,
   tracks, goals, tests and corrections; projection, presets and progress; events
   table and sync endpoint; IndexedDB store, sync model, sign-in, seeding, goal
   editor, test-day flow with stopwatch, dashboard, correct and void.
2. **PWA.** Service worker build step, precache, offline navigation, update
   prompt, persistent storage, tab coordination, offline E2E. Phases 1 and 2
   together are the first release.
3. **Training.** Exercises, contributions, session and set logging, training
   distribution chart.
4. **Schedule and history.** Test cadence, "test due", per-track charts,
   protocol-revision markers, variant grouping.
5. **Later, if needed.** Derived tags and their index, snapshots, a server push
   nudge, server reactions such as "behind schedule" mails, a balance score,
   export, encryption, reminders.

### Done in the first release

- **Phase 0:** shared account module with offline start (cached user, unreachable
  server, expired session); opt-in sliding session renewal in shared auth.
- **Phase 1:** everything listed above. Presets are seeded after the first sync
  confirms an empty log.
- **Phase 2:** everything listed above, including the update banner and an
  end-to-end test against the production stack.
- **From phases 3 and 4, as the dummy needs them:** exercises with primary and
  secondary contributions (add, edit, archive), session logging with sets, the
  week strip, session list and 28-day distribution; test weeks every 4 to 10 ISO
  weeks with "this week", "overdue since" and "next test week", one counted test
  day per due week, no early start, missed weeks in the goal history, and the cadence
  setting in Manage, which applies from the week of the change; per-track charts with the target line,
  protocol-revision markers and dashed variant series; the goal table.
- **Later additions:** full/half labels; at least one goal per exercise; equipment
  requirements on exercises; 41 exercise presets, seeded into new and existing logs;
  custom goals (reps, duration or score with a rubric) that join test days once they
  have a target; equipment items, equipment presets and the "Today I have…" filter on
  Training; live sessions (start, save each set, finish; resumed after a reload;
  Finish at last set or Discard for one left open; correcting and voiding saved sets),
  session focus, the exercise picker (focus, equipment, grouped by goal, search, show
  all), a unit per exercise, and the past-session form.
- **Training-day UX review (F1–F15):** unsaved set and test-day input kept on the
  device; an explicit stopwatch or typed-time source; typed reps that start empty;
  the set entry first with the next set ready after Save set; the load and amount
  cleared when the exercise changes; a session detail view to correct or void sets of
  any session; a confirmed void; Finish at last set dropping an unsaved set; wrapping
  history rows; the past-session picker without today's equipment and hidden search
  matches offered; Start, Continue and Log past session on Today and every Training
  view; test-day navigation (top and focused heading, skip moves on, the summary opens
  a test); a "refused" sync warning with readable details; 44 px hit areas.
- **Second training-day review (G1–G21):** the past-session form kept on the device;
  a changed exercise clears everything typed, in the live entry and past-session rows;
  Finish asks about a half-entered set next to Finish (save or discard it and finish),
  and a stale session can save its typed set and finish at its last set; Cancel asks
  before typed input is lost; Save set focuses the next amount within the tap; an
  optional stopwatch for timed sets; "+ Add set" on a finished session; "Show older
  sessions" in Training; a picker with Recent, each exercise once and ranked search;
  a test opened from the summary returns there (Save & back, Cancel), its edit survives
  a reload, and a recorded stopwatch result reopens as a typed time; a refused test
  result shows its rubric scores and opens its test again, also on a completed day;
  larger hit areas (session cards, week strip, disclosures, adding equipment in place).
- **Session layout by phase:** focus and "Today I have…" open above the set entry
  before the first saved set, then one expandable "Focus: … · …" line in the status; the
  weighted-sets note is gone from Today and Training (the calculation is unchanged).
- **UX review (H1–H32):** set entries kept per session; a confirmed test-day start
  and a discard that frees the week; Close and a discard question on every sheet;
  two-step void, delete, retire and archive, with archived exercises restorable;
  skip on a recorded test names the result it replaces; progress from counted test
  days only, one change definition with dates; sync unavailable and the last
  successful sync; muted disabled buttons with reasons; retired targets keeping the
  headline and listed in Manage; renaming and archiving custom goals; a week strip
  with paging, test-day links and a test-day list; exercises under Training with a
  Floor only filter; goal sheet protocol and criteria; focused test headings; a
  smaller stopwatch ring on short phones; an optional start time for past sessions;
  consistent goal/target terms and unit grammar; whole reps targets; set counts with
  full and half sets; a per-criterion history; a display-name heading in the shared
  sign-in; the theme applied before the first paint.
- **Additional:** local auth mode (`AUTH_MODE=local`, no mail) skips the sign-in
  code throttles so browser tests can create many accounts.
- **Device data:** Sign out keeps the device's log; **Sign out and remove this
  device's data** in Manage removes it after a confirmed sign-out and refuses while
  changes are unsynced. A sign-out in any app on the origin drops the cached
  offline user.

### Remaining

- **Phase 3:** session notes.
- **Phase 4:** choosing the anchor week in the UI (the cadence is editable; a
  change continues from the last counted test week or starts this week); creating
  variant tracks and revising a protocol in the UI; unarchiving a custom goal.
- **Phase 5:** unchanged.
- **Equipment:** copying an item's weight into a set's load.
- **Smaller gaps:** the meta store does not hold the last user or build ID (the
  last user is in `createAppStorage`, the build ID is only sent with each sync);
  the client always replays fully instead of replaying only on late events;
  there is no erasure route; Kunludo does not use the shared account module yet.

## 8. Open questions

None. All questions from the planning rounds are answered; see
[decisions](decisions.md).

## 9. Risks and exclusions

**Risks:**

- Browser storage eviction, especially on iOS. Installing and syncing reduce it.
- A device clock far in the future: events more than a day ahead wait on the device
  until that time, and other devices ignore such HLCs when merging their clocks.
- Older installed clients meeting newer event versions; handled by keeping unknown
  events and the update prompt.
- Inconsistent testing technique can make results look better or worse than
  they are; visible protocols and revisions matter most.
- Solid 2 is a release candidate; read the installed `CHEATSHEET.md` first.
- Backups are still an open repository-wide topic.
- Sliding sessions are shared: a session kept alive by Vigla stays valid in the
  other apps too. Fixed 30-day sessions are the fallback.

**Left out:** CRDT libraries, event-sourcing frameworks, server read models, append
conditions, per-aggregate concurrency, Workbox, the Background Sync API, push
notifications, photos and video, wearable imports, social features, end-to-end
encryption, and automatic conversion between variants.
