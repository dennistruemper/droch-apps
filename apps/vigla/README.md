# Vigla

Vigla (Esperanto: "alert, vigilant") tracks movement and strength results at
`/vigla/`. It records training, runs regular test days and shows whether every
goal is on track, without rewarding the training of only one metric.

Vigla is an installable, local-first PWA. Events are the only data exchanged
between client and server. They are stored on the device in IndexedDB and in the
app's SQLite file on the server, which acts as a sync and backup peer.

- [Instructions](AGENTS.md): product and implementation rules for changes.
- [Architecture](docs/architecture.md): how the implemented app works.
- [Decisions](docs/decisions.md): what is settled and why.
- [Plan](docs/plan.md): remaining work.
- [Reviews](docs/reviews.md): what the first release and each review changed.
- [Click dummy](docs/dummy/index.html): the approved UI reference.
