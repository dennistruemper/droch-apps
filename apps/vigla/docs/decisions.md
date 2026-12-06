# Vigla decisions

All decisions below are settled. New proposals belong in a separate "Proposed"
section until the owner confirms them.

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
- **No `causationId`** for now. Adding an optional field later is backward
  compatible; it becomes useful when the server writes reactive events.
- **No envelope version.** The envelope is treated as frozen.

### HLC order instead of server order

Every replica sorts events by HLC and gets the same projection regardless of when
it synced. Server arrival order would make offline edits resolve as "last synced
wins", which is wrong for local-first.

Rules:

- The device writes its HLC state and the new event in one IndexedDB transaction.
- An event is never re-stamped after creation, because re-stamping would change
  its identity.
- The server does not reject events for clock skew. It logs a warning, and the
  client shows a clock warning when the server time differs noticeably. A clock
  in the future only moves the wall-clock part of later HLCs forward; order stays
  consistent.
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

A test day is due every 28 days. Each test day covers all active goals; a goal is
either recorded or explicitly skipped with a reason. Results can only be
recorded on a test day; there are no informal attempts.

**Why:** complete test days are comparable, and testing a favourite metric more
often cannot distort the picture.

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
assistance), optional RPE from 1 to 10 and an optional short note.

### Targets

Targets, target dates and starting values are entered in the app's goal editor.
The first test day serves as the baseline.

### English UI

The interface is in English.

### Sliding sessions for Vigla

Vigla renews the shared session while it is used; the other apps keep fixed
30-day sessions in their own code. The shared auth service gets a renew
operation: when less than half of the lifetime remains, it extends the session
and the cookie. Vigla's sync route calls it.

All apps keep sharing one session cookie, so one sign-in covers every app. A
session kept alive by Vigla therefore also stays valid in the other apps; only
someone who never uses Vigla signs in again every 30 days. This is accepted.
Separate per-app cookies were rejected because they would require a separate
sign-in for each app. If renewal turns out risky during implementation, fixed
30-day sessions are an accepted fallback.

### Shared account UI

The email-code sign-in flow moves from Vortoj's client into a browser-safe shared
module used by Vortoj and Vigla, with matching boundary rules and tests.

### No export for now

Server sync is the backup. An export of the raw event log can be added later.

### One active goal per track

A track has at most one active goal. A reached or abandoned goal is retired, and
the next goal is set afterwards; a mistyped goal is voided. Goals stay in the
history and charts show one target line per track.

### Fixed, interleaved test order

Every test day runs in the same order, alternating lower and upper body so each
part rests: squat form, max hang, deep squat hold, pull-ups, horse stance,
push-ups, bodyweight squats. New tracks are added to the end until the order is
changed explicitly.

**Why:** fatigue from one test affects the next, so results are only comparable
with the same order.
