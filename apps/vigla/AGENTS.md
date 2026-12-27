# Vigla contributor and agent instructions

The [root instructions](../../AGENTS.md) also apply. Read these instructions for
Vigla changes, including `migrations/vigla/`, `e2e/vigla.spec.ts`, the Vigla part
of `e2e/accessibility/audit.spec.ts`, the service-worker step in `tooling/service-worker.ts`
and the shared account module in `shared/src/account/`.

## Product rules

- Vigla tracks movement and strength goals at `/vigla/` for any signed-in user.
  Each user's log is private.
- Vigla shows information, not evaluation: no combined score, verdict or warnings.
- Test days cover every active goal in the fixed, interleaved preset order. Each
  goal is recorded or skipped with a reason. Results exist only on test days.
- One active goal per track. Variants are separate tracks.
- The UI is English and follows the approved [dummy](docs/dummy/index.html).
- There is no export. The server is a sync and backup peer.

## Implementation rules

- Events are the only domain data on the wire (`POST /api/vigla/sync`). Do not add
  stored server read models or other domain endpoints.
- The weekly email's unsubscribe link is the only other route. It writes an event.
- Never rename or remove an event type. Change a payload by adding a version with
  an upcaster in `src/domain/events.ts`. The projection reads only latest payloads;
  never fill missing fields there.
- Add golden examples to `src/domain/fixtures/` for every new type, version or enum
  value. The examples are append-only: never edit or remove one.
- Events are immutable. Correct or void entities with new events. The server
  trigger aborts every `UPDATE`. On the client, only `serverSeq` and the derived
  `rejected` flag change on a stored record. If two envelopes have the same ID,
  archive the local envelope verbatim before installing the accepted one.
- Order comes from the HLC event ID. `serverSeq` is only the pull cursor.
- The projection must not depend on arrival order. Keep `project()` pure and total.
- The service worker must never intercept `/api/*` or sibling apps.
- Test offline behaviour against the production stack (`bun run test:stack`). The
  worker registers only in production builds.

## Local documentation

- [Architecture](docs/architecture.md): modules, data flow, sync, PWA and tests.
- [Decisions](docs/decisions.md): settled rules. Do not reopen them without the owner.
- [Plan](docs/plan.md): remaining work only.
- [Reviews](docs/reviews.md): what the first release and each review changed.
