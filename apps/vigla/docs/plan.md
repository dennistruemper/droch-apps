# Vigla plan

Remaining work only. Settled rules are in [decisions](decisions.md), the implemented
structure is in [architecture](architecture.md), and what the first release and the
reviews changed is in [reviews](reviews.md).

## Remaining

- **Training:** session notes.
- **Schedule and goals:** choosing the anchor week in the UI (the cadence is
  editable; a change continues from the last counted test week or starts this
  week); creating variant tracks and revising a protocol in the UI; unarchiving a
  custom goal.
- **Equipment:** copying an item's weight into a set's load.
- **Smaller gaps:** the meta store does not hold the last user or build ID (the last
  user is in `createAppStorage`, the build ID is only sent with each sync); the
  client always replays fully instead of replaying only on late events; there is no
  erasure route; Kunludo does not use the shared account module yet.

## Later, if needed

Derived tags and their `multiEntry` index, snapshots (only once a measured cold
replay exceeds about 100 ms), a server push nudge instead of polling, server
reactions such as "behind schedule" mails, a balance score, export, encryption and
reminders.

## Open questions

None. All questions from the planning rounds are answered; see
[decisions](decisions.md).
