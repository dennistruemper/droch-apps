# Vigla

Vigla (Esperanto: "alert, vigilant") tracks movement and strength results at
`/vigla/`. It records training, runs regular test days and shows whether every
goal is on track, without rewarding the training of only one metric.

Vigla is planned, not implemented. This folder holds its documents until the app
package exists:

- [Decisions](docs/decisions.md): what is settled and why, plus proposed defaults.
- [Plan](docs/plan.md): domain model, event catalogue, sync, PWA, repository
  integration, phases and open questions.

Vigla is an installable, local-first PWA. Events are the only data exchanged
between client and server; they are stored on the device in IndexedDB and in the
app's SQLite file on the server, which acts as a sync and backup peer.
