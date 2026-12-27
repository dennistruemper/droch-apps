# Vigla decisions

Settled decisions and why they were made. Proposals wait in the
[Proposed](#proposed) section until the owner confirms them. How Vigla is built is in
[architecture](architecture.md), the remaining work in the [plan](plan.md), and what
each review changed in [reviews](reviews.md).

## Settled

### Event sourcing, local-first, events only on the wire

Every domain change is an immutable event. The client stores events in IndexedDB
and works fully offline. Client and server exchange only events; there are no
resource endpoints for domain data. The server stores events in the Vigla SQLite
file and is a sync and backup peer. Shared sign-in stays on the existing
`/api/auth` contract, which is infrastructure rather than Vigla domain data.

**Why:** offline use, instant UI, multi-device sync and a server backup, with one
simple model on both sides.

### Base event envelope

```ts
/** "<13-digit wall ms>:<4-digit counter>:<deviceId>", sorts as a string */
type Hlc = `${string}:${string}:${string}`;

type Envelope<Type extends string = string, Payload = unknown> = {
  id: Hlc; // unique, sortable, immutable; also the canonical order
  type: Type; // "test.result-recorded"
  version: number; // payload version for this type
  actorId: string; // stable shared-auth user ID; must match the session user
  occurredAt: string; // domain time, ISO 8601 with local offset
  payload: Payload;
};
```

- **`id` is a hybrid logical clock (HLC).** One field serves as identity,
  idempotency key and replay order. The device ID is part of the HLC, so there is
  no separate `deviceId` field; a parse helper extracts it.
- **`version`** is the payload version per event type. Old events are upcast on
  read by pure, tested functions. Stored events are never rewritten. A new
  meaning needs a new version and an upcaster; a new concept needs a new type.
- **`actorId`** stays even though each user has a private log. It stops pending
  events of one user from being uploaded under another account on a shared
  device.
- **`occurredAt`** is a domain fact, for example logging yesterday's workout. It
  never decides order.
- **No `causationId`** for now. It becomes useful when the server writes reactive
  events. Adding it is not automatically compatible: `envelopeSchema` is a strict
  object, so every reader that predates the field would refuse an envelope that
  carries it (see [event format compatibility](#event-format-compatibility)).
- **No envelope version.** The envelope is treated as frozen.

### Event format compatibility

The server serves the client, so a server older than its client exists only after a
rollback. A client older than the server is a cached installed app; when it cannot
read a sync response it stops syncing and shows "Update needed" while keeping its
events. The rule that matters is: **stored and queued events of every format that
was ever written stay readable.** Devices keep their log forever, and an offline
device can push events written by an old build long after a new one shipped.

- **Golden examples instead of a schema lock file.** `src/domain/fixtures/` holds
  example payloads for every `(type, version)` ever written, plus envelope variants:
  without optional fields, with all of them, every enum value, and the largest
  lengths, values and lists. Tests run each through the real read path: `readPayload`
  with upcasting to the latest version, `project()` without unknown events, and the
  server store accepting it as a push from an old offline queue. The examples are
  append-only. Every new type, version or enum value needs examples; the tests fail
  without them.
- **No hidden upcasting.** The projection reads only latest-version payloads. A
  missing field is filled by a versioned upcaster in `events.ts`, never by lookups in
  the projection, so an old event means the same thing in every build.
- **Server safety net.** A stored row that no longer parses is skipped (and logged)
  when the server builds a pull page, instead of failing every sync of its user.

**Why:** a lock file of schema shapes only says that a schema changed, not whether
the old events still read correctly; running real old events through the real code
does.

### HLC order instead of server order

Every replica sorts events by HLC and gets the same projection regardless of when
it synced. Server arrival order would make offline edits resolve as "last synced
wins", which is wrong for local-first.

Rules:

- The device writes its HLC state and the new event in one IndexedDB transaction.
- An event is never re-stamped after creation, because re-stamping would change
  its identity.
- Small clock skew is accepted: the server logs a warning, and the client shows a
  clock warning when the server time differs noticeably.
- A clock far in the future would win every last-edit-wins merge and drag every
  device's HLC forward. So the server holds back events whose HLC wall is more than
  24 hours ahead of server time as `clock-ahead` (retryable: they stay pending and
  are accepted once that time is reached, and the sync sheet explains why), and
  `receive` ignores remote walls more than 24 hours ahead of the local clock. The
  HLC schema refuses wall times after 2100, far below the 13-digit ceiling, so the
  counter can never overflow it.
- The server stores a digest of each event. The same `id` with a different digest
  is a visible `id-conflict` and is never silently overwritten.

### Server sequence is only a sync cursor

The server assigns `serverSeq` and `receivedAt` on accept. `serverSeq` only answers
"everything stored after X" for pulls; it never orders domain events and is not
part of the shared envelope. An HLC cursor would miss events from a device that
was offline for a while, because their HLCs are older than the cursor.

### No append conditions, deterministic merge

Every valid event is accepted. Conflicts are resolved in the pure projection:

- Facts (results, sets, test days) are kept together; nothing is lost.
- Definitions and corrections: the last edit by HLC wins, per field or entity.
- A void always wins over a correction.

Two devices correcting the same result concurrently resolve silently by last edit
wins. This is accepted.

**Why:** append conditions (DCB style) and per-stream optimistic concurrency add
complexity and reject legitimate offline writes, for little gain with one person
and a few devices.

### Immutability

The envelope never changes after creation.

- **Server:** a SQLite trigger aborts every `UPDATE` on the events table. `DELETE`
  stays possible for erasure.
- **Client:** a record is `{ event, tags, serverSeq? }`. Only the nested `event`
  is immutable; `serverSeq` is set on acknowledgement and `tags` can be rebuilt.
  The store module only exposes append, acknowledge and rebuild-derived
  operations, none of which write `event`.

### Tags later, derived, client first

Tags such as `session:654231` or `track:pull-up-standard` are not part of the
envelope. When needed, a pure `tagsOf(type, version, payload)` derives them, and a
`multiEntry` IndexedDB index on the record's `tags` field serves the queries.
Adding a tag kind means recomputing tags for all events; no event changes. The
user is never a tag: ownership is a required column and the security boundary.

The server stores no tags now. Server reactions such as a "behind schedule" mail
would run the same pure projection over stored events; a read model or derived
tags can be added then. Server-written events would use their own HLC device ID
and the user's `actorId`.

### Open to any signed-in user

Any signed-in user can use Vigla, each with a private event log. There is no
allowlist. In practice the owner may be the only user, so the design stays
simple; per-user isolation is still required because accounts are shared
across all apps.

### Opus plan as the base

Of the two compared plans, the Opus variant is the base: fine-grained fact events,
HLC order, client-side projections only and no server read models.

### Test days

Each test day covers all active goals; a goal is either recorded or explicitly
skipped with a reason. Results can only be recorded on a test day; there are no
informal attempts.

**Why:** complete test days are comparable, and testing a favourite metric more
often cannot distort the picture.

### Test weeks

Test days are organised by ISO weeks (Monday to Sunday). A test is due in every
N-th week; N is set in Manage from 4 to 10 weeks and defaults to 4. Without a
cadence change the grid starts at the week of the first completed test day.

A cadence change applies only from the week it was made (the local date of the
event). Weeks before it keep the grid they had, so past due weeks, counted test
days and missed weeks never change. Each change starts a new grid segment from
its own week; changes apply in HLC order, and a later one replaces segments that
start in or after its week. The first due week of the new segment is:

- after a counted due week D: D plus the new cadence, or this week if that is
  already past. A test day counted this week stays counted for this week;
- otherwise (this week due, overdue, or no test day yet): this week. A missed
  due week before the change stays missed.

Choosing the same cadence again changes nothing.

- Exactly one test day counts per due week.
- A test day can only start in a due week, or later if that due week was missed:
  ill in due week 10, a test day in week 11 counts for week 10, and the next due
  week stays week 14.
- No early tests. Before a due week starts, starting a test day is not offered;
  the domain (`testDayStart`) and the start form refuse it too.
- After several missed due weeks, a late test day counts only for the most recent
  one. The earlier ones stay missed and are not caught up.
- A second test day in a due week that already has one is not offered. If one
  arrives anyway, for example synced from another device, the first by HLC counts.
  The other stays in the history as an extra test day and is not the week's result.

Today shows "Test week: this week", "Overdue since week of <Monday>" or "Next
test week: week of <Monday> (in N weeks)" without a start button. The goal page
lists missed due weeks as "missed" between its test days.
`schedule.test-cadence-set` carries `{everyWeeks, anchorWeek}` (a Monday). It
replaced `{everyDays, anchorDate}` in version 1 before the first release, without
an upcaster. `anchorWeek` is one due week of the new grid, chosen by the client as
above; the grid runs every `everyWeeks` weeks through it, but only from the week
of the event's own date onward. Before the first release the anchor was the
original anchor and a change re-gridded all history; version 1 changed meaning in
place, without a new version, because it was still unreleased.

**Why:** a week is easier to plan around than an exact day. One test day per due
week keeps test days comparable and evenly spaced; late test days must not shift
the grid or catch up on weeks long past. Re-gridding history on a cadence change
turned past test days into "missed" or uncounted weeks; continuing from the last
counted week matches "the next test is N weeks after the last one".

### Information, not evaluation

Vigla shows each goal on its own: results per test day, baseline, target and
target date, as numbers and charts. There is no combined score, verdict or
"on track" judgement for now. Training is shown as the distribution of sets per
goal over the last 28 days, without warnings.

**Why:** the owner is likely the only user and prefers to read the charts. A
balance score can be added later as a pure function over the same projection.

### Deep-squat form rubric

Five criteria, each scored 0 (no), 1 (partly) or 2 (yes): heels stay down, hip
below knee, neutral spine, knees track over toes, relaxed for 10 s. Total 0–10.
The rubric is part of the track's protocol, so a revision is visible in charts.

### Variants

A variant is its own track with its own goal. Charts group tracks of the same
metric family but never convert numbers between variants.

### Training sets

A set records reps or seconds, optional extra load in kilograms (negative for
assistance; a +/− button next to the number sets the sign, since a phone's number pad
has no minus), optional RPE from 1 to 10 and an optional short note. The exercise
decides whether its sets record reps or seconds (see exercise units); a set has no
unit toggle of its own.

### Effort input

The app never asks for or shows "RPE". The set's effort is asked in plain words and
stored as RPE 1–10 in the set events, unchanged:

- Reps exercises ask **Reps left?** ("How many more could you have done?") with the
  buttons 0, 1, 2, 3 and 4+, stored as RPE 10, 9, 8, 7 and 6.
- Seconds exercises ask **Effort** with max, hard, medium and easy, stored as RPE 10,
  9, 8 and 6.
- The answer is optional and single: tap to choose, tap the chosen one again to clear.
  The buttons follow the exercise's unit; changing the exercise clears the answer.
- Saved sets read back the same way: reps 10 → "0 left", 9 → "1 left", 8 → "2 left",
  7 → "3 left", 6 or less → "4+ left"; seconds 10 max, 9 hard, 7–8 medium, 6 or less
  easy. Every stored value from 1 to 10 shows as one of these and selects its button.
- Effort and note sit in a **More** fold below amount and load in every set entry
  (live and next set, past-session rows, set correction, a set added to a finished
  session). It opens by itself when it holds a value, such as a corrected set with an
  effort or a restored draft, and closes again for the next live set, so the default
  entry stays compact and Save set stays above the tab bar at 320 × 640.

**Why:** new users do not know what RPE is; "reps left" and effort words need no
explanation and map onto the same 1–10 scale, so existing events stay valid.

### Targets

Targets, target dates and starting values are entered in the app's goal editor.
Without a chosen baseline, the first counted result after setting the target serves
as the baseline (see below).

### Baselines are counted results

Only a counted result can be a goal's baseline: recorded (not skipped or replaced on
its day), not voided, on a completed test day that counts for a due week. The goal
editor offers only those. When a chosen baseline stops qualifying (it is voided, its
day is discarded, or it was replaced), the goal falls back to the first counted
result on or after the day the goal was set, or to none, and the goal page says in
a short note that the baseline changed and why. Saving the goal again records the
automatic baseline.

**Why:** a result that counts for nothing elsewhere must not anchor a goal's
progress, and a silent change of the baseline would be confusing.

### English UI

The interface is in English.

### Sliding sessions for Vigla

Vigla's sync renews the shared session once less than half of its 30-day lifetime
remains; the other apps never renew. Because the cookie is shared, a session kept
alive by Vigla stays valid in every app. This is accepted; separate per-app cookies
would need a sign-in per app, and fixed sessions remain the fallback. See the
[root decision](../../../docs/decisions.md#viglas-shared-changes--2026-12-13).

### Shared account UI

The email-code sign-in flow lives in the browser-safe shared account module used by
Vortoj and Vigla. It also announces a successful sign-out to the other apps on the
origin (see below and the
[root decision](../../../docs/decisions.md#viglas-shared-changes--2026-12-13)).

### Device data after sign-out

Sign out keeps this device's log, drafts and device ID. They belong to the user ID,
so they come back with the next sign-in to the same account, and unsynced changes
are never lost by signing out. **Sign out and remove this device's data** (Manage)
is the explicit way to clear a shared browser: it first asks, then signs out, and
only once the server confirmed the sign-out removes the IndexedDB log (with the
conflict archive and device ID), the drafts and the dismissed refusals. Theme
settings stay. It refuses while changes have not reached the server or the session
is not confirmed online, and warns that changes the server refused for good exist
only on this device.

All apps share one session cookie. The last known user that lets Vigla open offline
is dropped when any app on this origin signs out: the shared account module records
a successful sign-out in `localStorage` (`droch:auth:signed-out`, a time). An open
Vigla tab hears it as a `storage` event and shows sign-in; a Vigla opened later
ignores a cached user remembered before that time. When online, a session check
that finds no session also clears it. Kunludo's own account flow announces its
sign-out the same way.

**Why:** a shared or lent device must not keep opening someone's log offline after
they signed out elsewhere, and removing data has to be a choice that cannot drop
unsynced work by accident.

### No export for now

Server sync is the backup. An export of the raw event log can be added later.

### One active goal per track

A track has at most one active goal. A reached or abandoned goal is retired, and
the next goal is set afterwards; a mistyped goal is voided. Goals stay in the
history and charts show one target line per track.

### Only valid events are created

The UI never creates an invalid event. Every form enforces the payload schema's
bounds, taken from the shared `limits` in `src/domain/events.ts`, shows an inline
message and does not submit. In addition, `append` validates every draft against
its payload schema and the envelope, and refuses events over the per-event size
limit. A refusal is a bug, shown as a toast; nothing is written.

### Sync safety

- **Another account's cookie.** Each sync names the device log's user
  (`expectedUserId`). When the session belongs to someone else, the server answers
  409 before pushing or pulling. The client handles it like a signed-out session:
  syncing pauses, pending events stay untouched, and sign-in asks for that user.
- **Oversized pushes.** On 413 the client halves the push batch down to one event;
  one event still too large alone is rejected as `too-large`. The next sync starts
  with the full batch. The server measures each event in UTF-8 bytes.
- **Final and retryable rejections.** `invalid`, `too-large` and `id-conflict` are
  final: the events leave the projection and are listed under "Not synced" with their
  date and readable details (exercise, amount, load, effort and note of a set; goal and
  value of a result or target, and each rubric score), so they can be entered again;
  a test result links back to its test (see test-day input). An entry also says what
  is hidden because it is missing, such as "3 results and 1 target depend on it and
  are hidden" for a refused goal definition. Refused events are not
  pending, so the sync pill shows "N refused" instead of "Synced" until the user
  dismisses the warning (remembered per user in `localStorage`), and the sync sheet
  never says that everything is synced while it holds refused events.
  `unknown-type`, `actor-mismatch`, `clock-ahead` and `quota` stay pending and
  visible and are retried; the sync sheet explains `unknown-type` ("The server is
  older than this app"), `clock-ahead` and `quota`.
- **Unreadable responses.** A network error, or a 200 whose body breaks off, is
  retried with backoff. Only a body that parses but fails the response schema means
  the app is outdated ("Update needed"), which stops syncing until a reload.
- **Server log identity.** The Vigla SQLite file holds a random log ID created
  by a migration, and every sync response includes it. When the row is missing,
  the server creates a new random ID on the next request (insert if absent, then
  read, so concurrent requests agree). When it differs from the one a device
  stored, the device resets its cursor to 0, clears all `serverSeq`
  acknowledgements and pushes all its events again (pushes are idempotent by
  digest). The first sync only stores it.
- **Restored server file.** A backup restored over the file keeps its log ID but
  lacks later events, and may number new events with sequence numbers devices
  already hold. Each sync therefore names the ID of the device's event at its
  cursor (`cursorId`). When the server has no event there or another one, it
  answers `resetCursor` without pushing or pulling, and the device starts over as
  for a new log ID. A device whose cursor the restored file still has continues
  normally. No operator step is needed. Confirmed by the owner (A1). A pulled or acknowledged sequence number
  that another local record still holds clears that stale acknowledgement (the
  record is pushed again) instead of aborting the sync on the unique index.
- **Limits per user.** Sign-up is open and the Vigla file shares a volume with
  every app's data, so the server caps each user's stored events (200,000, about 15
  years of expected use) and sync requests (300 a minute, in memory, per backend
  instance). Events over the cap are held back as `quota` and stay on the device;
  the sync sheet says the server log is full. Too many requests get 429 with
  `Retry-After`, and the device backs off at least that long. Confirmed by the owner
  (A4).

### Sync conflicts

When two different events share an ID, sync uses the accepted event. The server
returns that event for the signed-in user even if it is behind the pull cursor.
The original local change stays in the device's conflict archive.

Once caught up, Vigla re-submits a conflicted set automatically if its session
and exercise already existed in the accepted history and the set ID is unused.
Discarded sessions are excluded. The retry keeps the original set ID, workout
time and logical clock position so corrections and voids still apply. Other
conflicted changes stay under "Not synced" to avoid overwriting a result or
applying a change to the wrong entity. Sync continues automatically in either case.

### Repeated definitions

A repeated `track.defined`, `metric.defined`, `exercise.defined`, `equipment.added`
or `equipment.preset-defined` for an existing ID changes nothing. Only the first in
HLC order creates the entity; later changes come only from revise, rename, archive,
contribution, equipment, unit and change events.

**Why:** presets seeded on two devices must not undo a protocol revision or a
rename that sorts between them.

### Fixed, interleaved test order

Every test day runs in the same order, alternating lower and upper body so each
part rests: squat form, max hang, deep squat hold, pull-ups, horse stance,
push-ups, bodyweight squats. New tracks are added to the end until the order is
changed explicitly.

**Why:** fatigue from one test affects the next, so results are only comparable
with the same order.

### Full and half contributions

An exercise pays onto a goal fully or half. The stored values stay `primary` and
`secondary` (1 and 0.5 in the 28-day distribution); every label in the UI says
"full" and "half". There is no rule that an exercise needs a full goal, but every
exercise must pay onto at least one goal; the exercise editor refuses to save one
without a link.

### Exercise presets

Vigla ships exercise presets with deterministic `preset:exercise-…` IDs, their goal
links and the equipment they need, next to the seven goal presets. Every test
movement is an exercise linked fully to its own goal ("Squat form practice" for the
squat form). An empty log receives all presets after the first sync. An existing log
receives, after each session's first sync, only the presets it lacks: an archived
or renamed preset exists and is not recreated, a preset is skipped when the user
already has an exercise of that name, and links are seeded only with a new
exercise, so a link the user removed stays removed.

### Equipment

`exercise.defined` carries `equipment: EquipmentKind[][]`: the outer list is "all
of", each inner list "one of"; `[]` is the floor only. The floor is always available
and never listed. The kinds are wall, pull-up bar, low bar, rings or TRX, box/bench/
chair, kettlebell, dumbbell, resistance band, heel wedge, dip bars, towel and door
frame or post. `exercise.equipment-set` changes it, last edit wins. Definitions
written before the field existed read as floor only (v1 changed in place before the
first release).

Each user keeps their own equipment items (kind, name, optional weight in kg for
kettlebells and dumbbells) and named presets such as Gym or Park, which are sets of
those items. No preset content is shipped; the names are only offered as
suggestions. Events: `equipment.added`, `equipment.changed`, `equipment.removed`,
`equipment.preset-defined`, `equipment.preset-changed`, `equipment.preset-removed`
and `equipment.today-set {equipmentIds, presetId?}`. Preset events use the
`equipment` area because the frozen envelope allows no hyphen in the area. Changes
are last edit by HLC; removal is final. Removed items drop out of presets and the
selection in the projection, without further events.

Training has an Exercises view with "Today I have…": a preset selects its items,
single items toggle, and Clear empties the selection. An empty selection is no
filter. Otherwise the list shows only exercises whose every group has a selected
item of one of its kinds, and says how many are hidden. The session logger lists
the hidden ones last. Copying an item's weight into a set's load is out of scope.

### Custom goals

Manage creates custom goals as a metric and a `standard` track: name, kind (reps,
duration in seconds, or score in points), test protocol and, for scores, a rubric of
1–10 criteria; the target slider runs to twice the number of criteria. Custom tracks
follow the presets in the fixed test order. A test day plans only tracks with an
active goal, so a custom track joins test days once it has a target.

### "Today I have…" applies for one day

The equipment selection applies only on the local date it was made; the next day
starts without a filter until the user picks again. This follows the event name and
avoids a stale "Gym" filter at home. Confirmed by the owner.

### Live training sessions

A session is logged while it happens:

- **Start session** appends `training.session-started` at once (`occurredAt` now). It
  is offered on Today and above every Training view, next to **Log past session**;
  while a session runs, the same place shows **Continue session**.
- Each set is saved on its own (**Save set**), appending `training.set-logged` with
  the real time. A saved set is corrected or voided with `training.set-corrected`
  and `training.set-voided`, from the running session or, for any session including
  finished and past ones, from its detail view opened from the Training history.
  Voiding is final, so it asks first and names the set.
- **Entering sets.** The layout follows the session's phase. Before the first saved
  set, focus and "Today I have…" are open above the set entry, since they decide what
  the exercise picker offers. From the first saved set on, both fold into one line
  of the session status above the set entry ("Focus: Hang, Pull-ups · Park ›", or
  "Focus: none · No equipment set ›") that expands in place, and the screen shows from
  the top again, so Save set stays clear of the tab bar on a 320 × 640 phone. The saved sets follow, newest first,
  with all but the latest three collapsed. Confirmed by the owner (replaces the
  earlier entry-first layout with focus and equipment folded below the set). Save set opens the next entry at once, with
  the same exercise and load, and puts the cursor in its amount within the same tap,
  so a phone keeps its keyboard and a repeat needs only the amount. A timed exercise
  puts the focus on the stopwatch's Start instead, without a keyboard. The entry names
  the exercise's last amount and load, and counts the rest since the last set for up to
  an hour, both as information only. An error shows as a prominent toast as well as
  above Save set, and marks the amount when that is the reason. Changing an
  already chosen exercise clears amount, load, effort, note and the stopwatch, here and
  in the past-session rows; values typed before the first pick stay. Cancel closes the
  entry and shows "+ Add set", which reopens it with the previous exercise and load;
  when something was typed (an amount, effort, note, a changed load or a used stopwatch)
  it asks first. The prefilled exercise and load alone never count as typed.
- **Timed sets.** An exercise in seconds offers an optional stopwatch in the set
  entry. Stopping it, or Save set while it runs, fills the seconds unless they were
  typed; a typed value always wins, as on test days, and clearing it hands the amount
  back to the stopwatch. Start counts down five seconds to get into position; a tap
  meanwhile starts at once, Resume never waits, and Save set during the countdown
  records nothing. The screen stays on while a stopwatch runs, here and on test days,
  where the browser allows it. It is kept with the set being entered and runs on across a
  reload.
- **Finish session** appends `training.session-finished` now. The length is the
  time between start and finish, shown as "42 min". Finishing needs at least one
  saved set. With a half-entered set (anything typed, as for Cancel) it asks next to
  Finish: **Save set and finish** (the set, checked like Save set, then the finish in
  one append) or **Discard set and finish**; without saved sets only the first.
- The running session is derived from the log: the latest unfinished session by
  HLC. It survives a reload or closing the app, shows "Session running since 18:04"
  on Today, Training and the session screen, and appears on other devices after a
  sync. Only one session runs at a time: Start is offered only when none runs and
  re-checked against the log at the tap. If two devices start one offline, the later
  one by HLC runs; the other comes up once it is finished or discarded.
- **Left open.** A session started more than 12 hours ago is no longer continued.
  Opening the session screen offers **Finish at last set** (`training.session-finished`
  with the last set's time) or **Discard**; one without sets offers only Discard.
  Finish at last set drops a set left half-entered and the screen says so beforehand.
  When that set passes the Save set checks, **Save it and finish** keeps it: the set
  is logged at the last saved set's time (the session's start without one) and the
  session finishes at that time, in one append. An incomplete set cannot be edited
  there and is only described. Its saved sets stay correctable. Until then, lists and
  charts count it as ended at its last set. Confirmed by the owner (changes the
  earlier rule that only offered to discard the typed set).
- **Discard** (also offered while running, after a confirmation) appends
  `training.session-discarded {sessionId}`. The session and all its sets leave
  history and progress, including sets that arrive later from another device.
  The discard wins over a finish in any order. The original events stay in the
  log. Older discards were recorded as individual set voids and a finish at the
  start time. A finish at the start can also be legitimate, so replay keeps the
  original meaning of those events.
- **Log past session** keeps the backfill form: date, minutes and sets, written at
  once with domain times from the date and length. Its picker ignores today's
  equipment and has no focus. The form is kept on the device until it is saved or
  discarded (Discard asks first).
- **A forgotten set** is added from a finished session's detail view (**+ Add set**,
  the same fields and picker). It is a `training.set-logged` for that session with
  `occurredAt` set to the session's finish, so the session keeps its day and length
  and the set stays inside it. A running or left-open session takes sets only from
  the session screen.

**Why:** real times without typing a length, and a session that survives the app
being closed in the middle of training.

### Session focus and the exercise picker

The session screen has optional focus chips, one per goal, and "Today I have…" (the
day's equipment, above). Both are open above the set entry before the first saved set
and share one folded "Focus: … · …" line after it (see Entering sets). Opening
`/vigla/training/log` without a running session offers both, focus first, before Start. The focus is stored on the session
(`focusTrackIds` in `training.session-started`, optional) and changed during the
session with `training.session-focus-set {sessionId, focusTrackIds}`, last edit by
HLC wins.

A set's exercise is chosen in a picker sheet instead of a dropdown. It lists only
active exercises linked to a focus goal (full or half) that today's equipment
allows. "Recent" leads with the exercises of this session and the two sessions before it,
whatever the focus is, since training often rotates over three focus days (requested by
the owner, 2026-12-27; replaces the last five that match the focus). Those of the
earlier sessions still need today's equipment. Without a session, such as in the
past-session form, the three latest sessions count. The
rest appear once each, under their first full goal in the fixed test order (else
their first half goal), with their other shown goals named compactly; within a goal,
full links come before half, recently trained first, then by name. Without focus and
without an equipment selection it lists every exercise this way; exercises without a
listed goal follow under "Other exercises". A search lists only its matches: exact
names first, then names and then words that start with it, recently trained first,
then by name. It always looks through all exercises: matches that focus or equipment
leave out follow under "Outside focus and today's equipment", ready to pick. Typed
words match in any order, and one typo per word (from four letters on) is forgiven
when nothing matches as typed; without any letter there is no search. The phone's autocorrection is off for this field.
"Show all" drops focus and equipment for that pick. An entry shows its other goals and
the last amount, or its unit before the first set; full and half only set the order.
The sheet keeps its full height above the keyboard, so the search never moves
(requested by the owner after a real training, 2026-12-27; replaces "N matches outside
your filters" with Show).

### Exercise units

`exercise.defined` carries `unit: "reps" | "seconds"`, chosen in the exercise
editor, and `exercise.unit-set {exerciseId, unit}` changes it, last edit by HLC
wins. Holds, hangs, stretches, planks, the wall sit and carries are timed; every
other preset, including mobility drills such as 90/90 switches and ankle rocks,
counts reps. Version 2 of `exercise.defined` requires the unit. Version 1 had it
optional; its upcaster gives a definition without a unit `seconds` for the preset
IDs that were timed then (a frozen list in `events.ts`, independent of later preset
changes) and `reps` otherwise. `training.set-logged` still stores reps or seconds, so a unit change
never alters logged sets; a correction keeps the set's own unit.

### Unsaved input stays on the device

The set being entered (with its stopwatch), the past-session form and a test-day
attempt (typed or counted reps, rubric scores, a typed time, the stopwatch including
a running one, the current test and whether it returns to the summary) are kept in
`localStorage` per user, one slot each that names its session or test day, and
restored after a reload, an app switch or leaving the screen. The set entry slot
holds one entry per session (the five most recent): a screen showing no session or
another one never removes them. Edits of a completed test day are not kept as
drafts. They are not events
and never sync. The set entry is removed when it is saved or cancelled, the
past-session form when it is saved or discarded. A set sent with Save set stays in
the slot, with its set ID and apart from the next entry, until its append is stored.
After a reload the log decides: a set ID that is there was stored and is dropped
from the slot (never saved twice); one that is not comes back into the next entry
when nothing was typed there yet. When the next set was already typed (also when
the append fails), the unsaved set waits above the entry with **Save it again**
(same set ID) and **Discard set N**; the next set and Finish wait until it is
resolved. Every test-day draft names the
result version it was opened from, captured when it is created. An untouched draft
follows the log: when a sync or another tab changes that result, the form shows the
new value, and saving it never writes the old one back. An edited draft keeps its
input and, before it can be saved, asks **Keep mine** (the edit corrects the new
result) or **Take theirs** (the edit is dropped), also when it is restored after a
reload; confirmed by the owner (A14). All test-day drafts are removed when the day is completed. A stopwatch stores its start time, so it runs on.

**Why:** a phone switches apps or reloads mid-workout; typed values must not vanish,
while only finished input becomes an event.

### Test-day input

- A duration test records either the stopwatch or a typed time, chosen explicitly
  with **Use stopwatch** or **Enter time**. A typed time is recorded as typed even
  while the stopwatch runs; switching to a typed time stops the stopwatch and offers
  its current reading, each time, until a time is typed. A recorded duration reopens
  as a typed time, right after saving as after a reload, so the stopwatch never adds
  to a recorded time.
- A rep test has a number field next to the counter (+1, −1 and Reset stay). It
  starts empty, so 0 reps must be entered.
- A confirmed skip moves on to the next test. Every test starts at the top of the
  screen with its heading focused, and the summary opens any test by its name. A test
  opened from the summary offers **Save & back to summary** and **Cancel** (back
  without saving) instead of moving on; Review still walks through every test.
- A test result the server refused for good can be entered again: its "Not synced"
  entry shows each rubric score and **Enter again**, which opens that test of its test
  day, also a completed one (`/vigla/test?day=…&test=…`), and returns to the summary.

### Discarding a test day

An unfinished test day can be discarded from Today or its summary, after a
confirmation. `test.day-discarded {testDayId}` wins in any order: the day leaves
the schedule, the history and every progress view, its results count for nothing,
and its due week is free for a new test day. A completed test day cannot be
discarded. Starting a test day asks first ("Start now" / "Not yet").

**Why:** a test day started by mistake, or abandoned after an injury, otherwise
blocked the week for good and polluted the comparison between test days.

### Progress uses counted test days only

The Today table, goal summaries and changes are built from completed test days that
count for a due week. An extra test day (a second one in a week, or an early one
from an older client) stays in the goal page's result list labelled "extra test
day, not counted"; a day in progress is labelled "test day in progress, not counted
yet". Today's table never shows an in-progress column.

**Why:** comparable test days are the point of the schedule; an extra day must not
change the headline numbers.

### One definition of change

Everywhere (Today's Chg, the goal page, the test-day summary) a change is the
difference to the last recorded result of the same goal on an earlier counted test
day. When that result is not from the previous test day (it was skipped there), the
change names its date ("since Sep 13"). A skip on the latest day shows "skipped";
a first result shows "first". Arrows stay (↑ up, ↓ down, → unchanged).

**Why:** three screens used three different comparisons (previous test day,
baseline, last result), so the same goal showed different changes.

### Terms

A _goal_ is the measured thing (Max hang); a _target_ is the aim for it (60 s). A
goal is tested only while it has a target; targets are set, changed any time,
retired (reached or abandoned) or deleted when mistyped. Custom goals can be
renamed and archived (archiving retires the active target; it is final for now).
Retired targets and archived goals stay reachable from Manage, and a goal page
keeps its headline after its target retires. Units read as words in sentences
("1 rep", "45 s", "7 points").

### Sheets close explicitly

Every sheet has a visible **Close**. Closing, Escape or a tap on the backdrop with
unsaved changes asks "Discard your changes?" first. Destructive actions (void a
result, delete or retire a target, archive an exercise or goal, discard a test day)
take two steps. Archived exercises are listed under Training › Exercises with
**Restore** (`exercise.restored`, last of archive and restore by HLC wins).

### Exercises live under Training

Exercises, with the equipment filter, are Training's third view
(`/vigla/training?view=exercises&exercise=<id>` opens one). Manage keeps goals,
equipment, presets, cadence and sync. "Floor only" is a choice of "Equipment today"
(`equipment.today-set` with `floorOnly: true` and no items) that keeps exercises
needing no equipment.

### Backfilled sessions without a clock time

A past session takes an optional start time. Without one, it is written with
`timeUnknown: true` as ending now (today) or at noon (another day) and starting its
length earlier, but not before midnight of its date: people log a session after doing
it, so its finish should not lie in the future. The app shows no clock time for it or
its sets; sessions of the same day are told apart as "session 1 of 2".

### Theme before first paint

`index.html` applies the saved theme in a small handwritten inline script before the
first paint, and colour transitions stay off until the app has rendered. The app
still applies the theme itself through the shared settings. The script duplicates
the shared settings module (`@repo/shared/settings`): the theme list, the
`droch:vigla:` storage keys, the custom palette's shape with its font stacks and
colour-scheme threshold, and the app's default light and dark themes. A custom theme
without a valid palette falls back to the default theme for the system's colour
scheme, here and in the shared settings. `apps/vigla/test/theme-script.test.ts` runs
the script against the shared module for every stored theme, several palettes and
both colour schemes, so a change on either side fails the test until both agree.
The server's Content-Security-Policy allows this script by its SHA-256 hash, computed
from the served `index.html`, so editing the script needs no policy change.

**Why:** a bundled module cannot run before the first paint, and a test catches
drift more reliably than a comment.

### Privacy

Fitness results may count as health data. No analytics, and no third parties except
Mailtrap for users who switch on the [weekly email](#weekly-email). Each
user's data is isolated by `actorId` on the server and by database name on the
client. The server is the backup; erasing a user deletes their rows. Free-text notes
are limited to 1000 characters. Same-origin sibling apps could technically read
Vigla's IndexedDB and caches; this is the accepted shared-origin trade-off.

### Weekly email

The owner chose the content from examples and wanted a switch in the user settings.

- **Opt-in.** "Weekly email" in Manage › Account is off by default. The choice is the
  event `mail.weekly-set {enabled}`, so it works offline and syncs like other changes.
- **When.** Monday 08:00 Europe/Berlin for everyone, also after a week without
  training. Someone who switches it on after 08:00 gets the first one next Monday.
  After an outage of more than 48 hours that week's email is dropped, because "last
  week" would mislead.
- **Last week's email on request.** Switching it on asks whether to send last week's
  email now. **Send now** writes `mail.last-week-requested`; the server sends it when
  the event arrives, at most ten a day per user. It also counts as that week's Monday
  email, so asking on Monday at 07:00 does not bring the same email again at 08:00.
- **Content.** The test week status; last week's sessions, sets and time next to the
  week before; sets per goal for last week, the week before and the average of the
  last two periods between test weeks (8 weeks at the default cadence, fewer while
  there is less history). A goal without sets last week names when it was last
  trained. Start, latest and target per goal follow only after a week with a counted
  test day. No single sessions, best sets, changes or target dates.
- **Mean, not median:** the median of a goal trained every few weeks is 0.
- **Unsubscribe.** Every email has a signed link that works without signing in.
  Opening it only asks, because link scanners open links; the post writes a
  `mail.weekly-set` event with a server device ID and the user's `actorId`. This is
  the one Vigla route besides sync; it carries no domain data.
- **Mailtrap** receives the training numbers in the email. The owner accepted this;
  only users who switch the email on are affected, and the privacy policy says so.

The test-day summary shows start and target for the same reason the email does: they
matter right after a test, not every week.

### Accepted risks

- Browser storage eviction, especially on iOS. Installing and syncing reduce it.
- A device clock far in the future: events more than a day ahead wait on the device
  until that time, and other devices ignore such HLCs when merging their clocks.
- Older installed clients meeting newer event versions; handled by keeping unknown
  events and the update prompt.
- Inconsistent testing technique can make results look better or worse than they
  are; visible protocols and revisions matter most.
- Solid 2 is a release candidate; read the installed `CHEATSHEET.md` first.
- Backups are still an open repository-wide topic.

### Left out

CRDT libraries, event-sourcing frameworks, server read models, append conditions,
per-aggregate concurrency, Workbox, the Background Sync API, push notifications,
photos and video, wearable imports, social features, end-to-end encryption, and
automatic conversion between variants.

## Proposed

None at the moment.
