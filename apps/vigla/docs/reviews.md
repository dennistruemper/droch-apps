# Vigla reviews

A record of what the first release and each review changed. The rules that came out
of them are in [decisions](decisions.md), the resulting structure in
[architecture](architecture.md), and what is still open in the [plan](plan.md).

## First release

The first release grew in phases: 0, preparation (the shared account module and
session renewal in shared auth); 1, the core (envelope, HLC, catalogue, projection,
presets, progress, sync endpoint, device log, sign-in, goal editor, test days,
corrections); 2, the PWA (service worker, offline start, update prompt, persistent
storage, tab coordination); then the parts of phases 3 (training) and 4 (schedule
and history) that the approved dummy needs.

- **Phase 0:** shared account module with offline start (cached user, unreachable
  server, expired session); opt-in sliding session renewal in shared auth.
- **Phase 1:** as described above. Presets are seeded after the first sync
  confirms an empty log.
- **Phase 2:** as described above, including the update banner and an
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
- **Session layout by phase:** focus and "Today I have…" open above the set entry
  before the first saved set, then one expandable "Focus: … · …" line in the status; the
  weighted-sets note is gone from Today and Training (the calculation is unchanged).
- **Additional:** local auth mode (`AUTH_MODE=local`, no mail) skips the sign-in
  code throttles so browser tests can create many accounts.
- **Device data:** Sign out keeps the device's log; **Sign out and remove this
  device's data** in Manage removes it after a confirmed sign-out and refuses while
  changes are unsynced. A sign-out in any app on the origin drops the cached
  offline user.

## Training-day UX review (F1–F15)

unsaved set and test-day input kept on the
device; an explicit stopwatch or typed-time source; typed reps that start empty;
the set entry first with the next set ready after Save set; the load and amount
cleared when the exercise changes; a session detail view to correct or void sets of
any session; a confirmed void; Finish at last set dropping an unsaved set; wrapping
history rows; the past-session picker without today's equipment and hidden search
matches offered; Start, Continue and Log past session on Today and every Training
view; test-day navigation (top and focused heading, skip moves on, the summary opens
a test); a "refused" sync warning with readable details; 44 px hit areas.

## Second training-day review (G1–G21)

the past-session form kept on the device;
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

## UX review (H1–H32)

set entries kept per session; a confirmed test-day start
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

## Architecture review (A1–A24)

- **A1, A4, A7, A16:** a server file restored from an older copy is detected through
  `cursorId` and `resetCursor`; events with a wall clock more than a day ahead wait as
  `clock-ahead`; per-user limits of 200,000 events and 300 sync requests a minute;
  a 200 whose body breaks off is retried instead of reported as an outdated app.
- **A2:** golden examples keep every stored event format readable.
- **A3, A8, A18:** recovery from event ID collisions, a final session discard, and no
  replay when a sync changed nothing.
- **A5:** tests for the IndexedDB log and two-device convergence.
- **A6:** lint rules keep an app's domain, contracts and server independent of its
  client.
- **A9:** the pre-paint theme script applies the custom font and colour scheme, falls
  back to the system default for a broken palette and is tested against the shared
  settings.
- **A10:** **Sign out and remove this device's data**; a sign-out in any app drops the
  cached offline user.
- **A11:** the client split into one file per screen or sheet, with Model, Message and
  update for the goal and exercise forms.
- **A12:** the server logs the client build with refusals and unreadable rows.
- **A13:** a set sent with Save set stays on the device until it is stored.
- **A14:** a synced correction wins over an untouched test review; an edited one asks
  **Keep mine** or **Take theirs**, also after a reload.
- **A15:** sync starts only once the device log is open.
- **A17:** Reload goes straight to a new version another tab already activated.
- **A19:** only counted results can be a goal's baseline.
- **A20:** the root documents describe Vigla and its shared changes.
- **A21:** one job per document; this file holds the review records.
- **A22:** a refused change lists the changes hidden because they depend on it.
- **A24:** impossible calendar dates are refused; display helpers live in `format.ts`.
