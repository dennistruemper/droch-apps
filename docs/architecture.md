# Architecture

Shared infrastructure and email-code accounts are implemented. App behavior and
verification history live in the app directories:

- [Poker](../apps/poker/AGENTS.md)
- [Vortoj](../apps/vortoj/AGENTS.md)
- [Schlezaz](../apps/schlezaz/AGENTS.md)
- [Enigmo](../apps/enigmo/AGENTS.md)
- [Kunludo](../apps/kunludo/AGENTS.md)

See [decisions](decisions.md) for fixed choices versus proposed defaults.

## Stack

| Area         | Target                                                     |
| ------------ | ---------------------------------------------------------- |
| Tools        | mise, Node 24 LTS, pnpm workspaces                         |
| Frontend     | Solid 2, Vite, official Solid 2 plugin, Solid Router 2     |
| Styling      | Drochsign plus app themes and small app-specific CSS       |
| Backend      | Hono on Node, one modular server                           |
| Contracts    | Valibot schemas and inferred TypeScript types              |
| Persistence  | SQLite per app/auth, Drizzle, per-file SQL migrations      |
| Accounts     | Custom email-code auth, Mailtrap, database-backed sessions |
| Live updates | HTTP commands and SSE                                      |
| Quality      | Strict TypeScript, Oxlint, Oxfmt, Vitest, Playwright       |
| Deployment   | Docker Compose in Coolify                                  |

[Renovate](dependency-updates.md) proposes updates for dependencies, mise
tools, Docker images and GitHub Actions. Its repository policy is in
`renovate.json`; activation requires the hosted GitHub app. PR creation is allowed
all day, every day; automatic merges are limited to 01:00–04:59 Europe/Berlin
to reduce deployment disruption. Renovate supports only whole-hour windows, so
this stays within the requested 05:30 cutoff. Routine updates wait
three days, with a matching pnpm resolution cooldown for direct and transitive
packages. Renovate requires release timestamps; vulnerability-fix PRs bypass its
delay, while pnpm still enforces the repository installation policy. Renovate
squash-merges stable patch/minor updates after passing checks and rebasing onto
current `main`; major, prerelease/pre-1.0 and vulnerability updates stay manual.
It does not enable GitHub-wide auto-merge.

Vitest uses the matching V8 coverage provider. `pnpm check` collects unit/integration
coverage for all app, server, shared and tooling sources, including unimported
files; tests and declarations are excluded. HTML, LCOV and JSON totals are generated
under ignored `coverage/full/` and retained as a CI artifact. A separate changed-file report is available under `coverage/changed/`;
it does not measure only the changed lines or track historical test gaps.

The test image enables Istanbul instrumentation and frontend source maps through
the `BROWSER_COVERAGE=1` build argument. Ordinary production builds leave this off.
Playwright's shared fixture collects counters before navigation/reload and closure,
and on pagehide for page-initiated navigation. It includes explicitly created
multiplayer contexts. Source-mapped browser HTML, LCOV and JSON reports live under
`coverage/browser/` and are published by the browser test job. Browser and Vitest reports
remain separate: their instrumentation and measured source populations differ.
The pinned Vitest coverage report action renders both Istanbul-format datasets as
Actions summaries and updates two named PR comments per suite: a collapsed `all`
file table and an expanded `changes` file table. Both reuse the same reports and
overall totals; filtering file details does not calculate changed-line coverage.
The report-producing jobs request pull-request write permission; fork and Dependabot runs publish summaries
without comments. Per-file details are ordered by branch coverage;
long uncovered-line lists are omitted from comments.

PRs additionally run `pnpm test:coverage:gate <target-sha>` within the required
`foundation` gate, through a separate changed-line coverage job. Pinned,
hash-verified diff-cover combines line hits from the full Vitest and browser LCOV reports and requires 90% of added/modified executable lines
against the target merge base. Full checkout history makes that comparison available.
A line covered by either suite counts once; suite-specific statement/function/branch
reports stay separate. Missing inputs and tool failures block CI. The unified patch
result is published in the job summary and `coverage/patch/` artifact; main pushes
skip this PR-only comparison. Python 3.11+ is a development/CI dependency only, with
its isolated environment under `.local/coverage-gate/`. Agent obligations and the
no-bypass policy are in `AGENTS.md`; local commands are in README.

Exact versions are pinned in manifests and the lockfile. Node 24.21.0 and pnpm
11.25.0 are pinned in mise and Docker. CI uses `jdx/mise-action` to install both
tools from `mise.toml` and add them to PATH.
Solid 2.0.0-rc.13, its official plugin, and Router 2 compile and run together.
Compilation and type checking are separate; deployment verification requires both.

Accessibility checks use pinned `@axe-core/playwright` through the dedicated
`pnpm test:a11y` command and `playwright.a11y.config.ts`. Scans cover WCAG A/AA
rules through 2.2 plus separately identifiable best-practice rules, with light/dark
desktop and light mobile profiles. Raw axe results and violation screenshots are
attached to the Playwright HTML report. The ordinary browser suite excludes this
folder; CI runs the axe and functional browser suites concurrently on separate
runners against isolated production test stacks from the same image, with explicit
local auth for axe. Their output directories are siblings (`test-results/browser/` and `test-results/a11y/`), so startup cleanup
cannot delete the other suite's traces or attachments. Only the functional suite
collects browser coverage. Each job publishes its own reports and cleans up its
stack after its suite completes. Accessibility violations or audit errors fail the Check
workflow. Both suites inherit explicit `retries: 0` and `failOnFlakyTests: true`;
intermittent failures require a fix rather than retry masking. Failures produce an error annotation and summary; the HTML
report, raw results, screenshots and traces are uploaded for 14 days. The audit
itself asserts zero violations without exclusions or disabled rules. See
[the current results](accessibility-results.html).

The built-in Unicorn plugin adds explicitly selected correctness and allocation
checks; [the full rule policy](unicorn-lint-policy.md) records every enabled,
disabled and unavailable rule at the pinned versions. No ESLint engine or runtime
dependency is added.

Host/CI `pnpm check` enforces the custom Oxlint boundary rule and its rejection
fixtures. Oxlint also loads the vendored anti-slop plugin from
`tools/oxlint/anti-slop/`, with nine selected generic rules enabled as errors. The selection preserves
discriminated unions, immutable object construction, and explicit parsing
boundaries; see the anti-slop decision for the enabled rules. Its source, licenses, and revision
are recorded there; lint and formatting exclude the upstream snapshot and agent
assets. `oxlint` and `@oxlint/plugins` share the exact version 1.94.0. Type-aware linting
is enabled in the root Oxlint configuration using pinned
`oxlint-tsgolint` 7.0.2007. Selected equality, binding, type-import, TypeScript
suppression, union-exhaustiveness, and promise rules extend the correctness
category. Vitest checks are scoped to `*.test.ts`, including focused/duplicate
test detection and the plugin's correctness defaults. Existing `pnpm lint` and
CI `pnpm check` commands load this configuration automatically. The image build runs type checking and compilation. Oxlint JS plugins
hit [a Linux allocator bug](https://github.com/oxc-project/oxc/issues/20331) on the
small local Docker VM; do not remove boundary enforcement to work around it.

Docker fetches dependencies in a lockfile/workspace-configuration layer before copying
source files, then installs with `--prefer-offline --frozen-lockfile`. Cached packages
are reused, while missing registry metadata can be fetched for supply-chain policy
verification. Files are created as the non-root user instead
of recursively changing ownership after installation. The fetched store stays in
build/development layers and is excluded from the production image.

CI exposes type checking, lint/boundaries, formatting, unit/integration coverage,
image building, functional browser coverage, accessibility and changed-line coverage
as named jobs in the workflow graph. Quality checks, unit tests and the image build
start independently; matrices disable fail-fast so sibling failures remain visible.
The instrumented production image is built once and transferred as a one-day artifact
to both browser jobs. The image job uses Docker directly; its build stage installs
the pinned project tools and dependencies. Each browser runner installs Chromium
while downloading the image, then starts its own Compose migration gate and disposable stack, retagging the image for its checkout identity.
`pnpm test:stack` publishes an allocated loopback port with a distinct per-checkout
project, cookie and disposable SQLite volume; cleanup does not affect development
stacks. Worktree identity coverage remains in the ordinary unit tests.

The PR-only changed-line job downloads the Vitest and browser artifacts from the
same workflow run, including after test failures when reports exist. It runs the
shell/Python gate directly without installing Node or workspace dependencies.
Missing inputs fail the gate. The final `foundation` job always runs, writes a compact result table,
and fails on any failed, cancelled or unexpectedly skipped dependency. Only the
changed-line job may skip on main pushes. This keeps branch protection tied to the
complete workflow while exposing individual failures directly.

The active [main protection policy](repository-protection.md) requires PRs,
the GitHub Actions `foundation` check, an up-to-date branch and resolved review
conversations. Force pushes/deletion are blocked, and there are no bypass actors.
The recorded payload in `.github/rulesets/main.json` documents the live GitHub
setting; committing that file does not apply settings automatically.

## Layout and dependency direction

```text
apps/
  <app>/                 # one workspace package per app
    AGENTS.md            # scoped contributor rules and local doc links
    docs/                # app architecture, decisions and implementation status
    src/client/
    src/server/          # optional; browser-only apps omit server/storage
    src/contracts/
    src/domain/
server/                  # backend entry point, app registration, composition
shared/
  src/auth/              # server-only account API and schema
  src/account/           # browser-safe sign-in flow and sign-out notice
  src/mail/              # Mailtrap and no-op test implementations
  src/contracts/auth/    # browser-safe account contracts
  src/validation/        # browser-safe Valibot schemas for UUIDs, emails, dates, numbers
  src/database/
  src/storage/
  src/styles/
  src/settings/          # shared browser-only Settings component
tooling/
migrations/
```

App server modules own app-specific tables and queries. Shared database infrastructure
provides the connection and migration machinery, not unrestricted cross-app access.
The server composes app modules; apps do not import each other's internals.

Each package exposes intentional public entry points. Inside packages, folder modules
have explicit `index.ts` APIs. Oxlint enforces access through those APIs and checks
the direction of imports through both package exports and relative paths. An app’s
domain, contracts, and server modules are independent of its client. Clients can
import the domain and contracts while server modules stay behind the backend API.

Pure domain functions handle rules and transitions. Services wrap those functions
with explicit persistence, clock, randomness, and external service dependencies.
Expected rule failures are handled at the HTTP boundary; runtime schemas validate external data.

New client features with coupled state or asynchronous workflows use feature-local
typed models, discriminated messages and pure updates returning models and explicit
commands. Adapters execute effects and validate responses. Synchronous dispatch,
request IDs and server versions guard ordering, stale completions and disposal.
Simple independent controls and browser layout state can stay local to the view.
See [the contributor rules](../AGENTS.md#client-state-style) for the shared policy
and [Vortoj's examples](../apps/vortoj/docs/architecture.md#client-state-reference-implementations)
when an implementation reference is needed.

## Routing and adding apps

```text
/<app>/          app frontend
/api/auth/       shared account API
/api/<app>/      optional app commands, queries and event stream
/datenschutz/    shared privacy policy (German)
```

One domain and one application ingress. A typed registry supplies app IDs, URL
prefixes, and frontend build locations. Explicit server registration lives in one
composition file. Build and static-serving configuration derive from registration
rather than maintaining separate app lists.
Registry entries without server routes still participate in builds and hosting,
but do not provision a database, migrations or accounts. Only persisted apps own
SQLite files. Consult the registry for the current app inventory.

Each frontend configures its router and asset base for its prefix. SPA fallbacks are
scoped to the appropriate app. Unknown app paths, API endpoints, and missing assets
return errors rather than unrelated HTML.

Adding an app changes repository code and registration only, followed by deployment.
No extra DNS, domains, Coolify resources, or per-app ingress rules.

The backend serves one privacy policy at `/datenschutz/` from `server/src/privacy/`.
Apps link to it with `PrivacyLink` from `@repo/shared/settings`: the shared Settings
dialog and sign-in form include it, and apps without either place it on their
first screen. A new app needs the link, and new personal data, cookies or browser
storage need a matching update of the policy text.

An app definition may name a `serviceWorker` entry (Vigla does). After that app's Vite
build, `tooling/build.ts` bundles it with esbuild through `tooling/service-worker.ts`
into `dist/client/<app>/sw.js`, with the build ID and the list of built files to
precache. The worker's scope is the app's prefix; it never intercepts `/api/*` or
sibling apps. Workers register only in production builds, so offline behaviour is
tested against `pnpm test:stack`.

## Response security headers

The shared HTTP layer (`server/src/http/`) adds `X-Content-Type-Options: nosniff`
and `Referrer-Policy: same-origin` to every response. Every `text/html` response
outside the Vite development server also gets a Content-Security-Policy derived
from its own body:

```text
default-src 'self'; script-src 'self' 'sha256-…'; object-src 'none';
base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

`script-src` lists a hash per inline script in that document (only Vigla has one),
so the policy cannot drift from the HTML or Vigla's cached shell. There is no
`'unsafe-inline'` or `'unsafe-eval'`; styles, fonts, images, connections, manifests
and workers fall back to same-origin. Runtime styling goes through the CSSOM
(Solid style props, the custom theme, Vigla's theme script), which the policy
does not restrict; static `style` attributes and `<style>` elements are blocked.
Validation uses Valibot, which never generates code, so no bundle needs `eval` or
`new Function`. Input whose issue is shown to a person goes through `validate` from
`@repo/shared/validation`, so users see only the app's own messages, never Valibot's
defaults. API and SSE responses carry no policy; they are not documents.

The development server sends no policy because Vite injects inline code. Every
functional and accessibility browser test fails on violations reported by served
code (`e2e/content-security-policy.ts`); `e2e/content-security-policy.spec.ts`
checks the header on each entry page and that injected scripts and framing are
refused. See the [decision](decisions.md#content-security-policy--2026-12-13).

## Live state and persistence

Clients submit commands over HTTP. The server authorizes and validates them, commits
the resulting state, and then notifies connected clients over SSE. Connections carry
authorized snapshots and versioned updates. Reconnection reloads authoritative state.
Periodic snapshots and browser visibility changes reconcile missed updates.
The server-only `@repo/shared/events` module owns SSE timers, abort/cancel cleanup,
response headers and per-app stream shutdown. It checks already-aborted signals
and releases subscriptions even when they abort synchronously during setup. Apps
retain authorization, snapshot/error frames, subscription ownership and their
existing slow-reader policy. Account or room access must be checked on
event streams as well as commands.

One backend process owns `auth.sqlite` and each persisted app's `<app>.sqlite` under
`DATA_DIRECTORY`. Every persisted app and auth owns its table declarations, queries, and
migration history (`migrations/<id>/`). Shared database infrastructure opens files
through better-sqlite3/Drizzle, enables WAL and foreign keys, sets a busy timeout,
and applies migrations. Native-driver binaries are built for the image platform.
Auth owns users, verification codes, and sessions. App-specific table ownership
is documented in each app's architecture.

App code does not open or attach another module's file. The backend resolves
sessions through the public in-process auth API and passes stable user IDs to app
services. Apps check their own room/match permissions. User IDs are never reused;
cross-file references cannot use foreign keys. Account deletion must preserve
coherent game history through an explicit policy. No account-deletion API exists yet.
There are no distributed transactions: each game command commits in its own file.
Cross-file operations require explicit coordination when needed, not a generic
service framework. The database boundaries are ownership conventions, not a sandbox.

SQLite holds durable state. Connections and presence can be transient. Online
notifications are not the durable record of a move. Handle subscription/snapshot
races and missed notifications with version checks and reconciliation.

Private app state is filtered by the server for every HTTP and SSE payload.
Storage readiness blocks app requests during pending migrations. Expected failures
have actionable messages; unexpected failures return a reference and log error names
and codes without SQL parameters, request bodies, or credentials.

## Custom auth and mail

The auth module owns requesting a code, verifying it, session lookup, and logout.
The mail module owns Mailtrap integration. Apps consume these APIs without handling
verification internals. A server-only auth delivery-address lookup resolves stable user
IDs for app-authorized recipients; emails never enter browser account contracts. The
backend supplies the same environment-selected mail sender to auth and Kunludo.
Asynchronous cleanup handlers are awaited before database connections close.
The mail transport cancels unused provider response bodies on successful and failed
HTTP responses. Cleanup failures do not change delivery status or expose provider text.

- No passwords or password hashes.
- Store a keyed digest of codes; keep the key outside the database.
- Expiring, single-use codes with atomic consumption, attempt limits, and resend throttling.
- Secure random session tokens, protected token storage, expiry, and revocation.
- HttpOnly cookies, Secure in production, SameSite policy, and request-origin protection.
- Never log codes, session credentials, or API secrets.
- Runtime-validated configuration; `AUTH_MODE=local` uses a separate no-op mail implementation
  even if a token is present. Development and disposable test stacks select this mode.
- `AUTH_MODE=test` uses `9999`; a configured token enables Mailtrap delivery even in test mode.
- Public production mode sends random six-digit codes and requires Mailtrap credentials.
- Test mode never mails test accounts at `@droch.dev`; see [test accounts](#test-accounts).
- Missing tokens on localhost select test mode without sending. Sandbox delivery is optional
  using a numeric inbox ID. `NODE_ENV` controls runtime/cookie behavior, not auth mode.

Sessions are fixed at 30 days unless an app opts in to sliding renewal: the auth
module's `renew` extends a session with less than half its lifetime left and the
route sets the cookie again. Only Vigla's sync calls it; other lookups never renew.
Because all apps share one cookie, a session kept alive by Vigla stays valid in
every app.

The browser-safe `@repo/shared/account` module holds the email-code sign-in flow
(model, commands and view) that Vortoj and Vigla use; Kunludo keeps its own copy.
A successful sign-out writes its time to `localStorage` under `droch:auth:signed-out`,
also from Kunludo. Apps that cache a user for offline start (Vigla) ignore a user
remembered before that time and expire open tabs through the `storage` event.

Account creation happens on first verification. New accounts provide a display name;
a valid first code can request that name without consuming the code. Existing accounts
reuse their name without a new prompt once confirmed. A persistent name-confirmed flag
marks legacy accounts for one confirmation on their next code sign-in; confirmation
changes the shared default without rewriting existing game identities. Shared identity
does not imply access to every app or match; app authorization remains explicit.

Codes have ten-minute expiry, five verification attempts, a one-minute resend interval,
and five requests per address per hour. Thirty active addresses per minute bound mail
requests across addresses. Failed deliveries invalidate the code but retain all resend
and hourly/global throttling records. Consumption and attempt tracking commit synchronously.
The auth cookie is scoped to `/api`; sessions expire after 30 days and logout revokes
the digest. Auth APIs requiring an account check active sessions. Account-based apps also
authorize reads and streams and recheck sessions before sending. Emails never
appear in game snapshots.

## Test accounts

On test stages (`AUTH_MODE=test` or `local`, with auth configured) the server
builds `server/src/test-accounts/` from the application registry: an app's entry may
carry `testAccounts`, with scenario titles and descriptions and `createSeeder(db)`,
which writes one scenario for a user ID into the app's own database. Vigla's are in
`apps/vigla/src/server/seed.ts`. At start, if migrations are complete, the server
creates `<app>.<scenario>@droch.dev` for every scenario without an account;
otherwise it logs a warning and tries again at the next start. A failure is logged
and never stops the start.
`GET /test-accounts/` lists the scenarios and their accounts (`<app>.<scenario>.<n>@…`
for copies). `POST /test-accounts/<app>/<scenario>` checks the origin, creates the
next copy and redirects back. In other modes neither route nor the app-list link
exists. The test-mode mail sender skips `@droch.dev`. See the
[decision](decisions.md#test-accounts-on-test-stages--2026-12-13).

## Styles and browser storage

Drochsign is vendored as an unmodified snapshot in `shared/src/styles/drochsign.css`;
its revision and update process are recorded in `UPSTREAM.md`. Integration overrides
are separate in `index.css`. Use its semantic styles and two-color theme variables. Readable text stays at full
opacity; size, weight and spacing provide hierarchy. Integration overrides also
keep placeholder and disabled-control labels readable. Each app has its own
light and dark defaults in appDefinition.themes and may add theme definitions and
styles for specialized UI. A shared AppAppearance provider wraps each app before its
screens, applies the stored per-app choice, and follows prefers-color-scheme while
System is selected (also the fallback for absent or invalid choices). It owns the
media listener and its cleanup; the shared Settings picker consumes this app-local
provider. Use app default restores System. Explicit saved presets/custom themes
remain fixed when the operating-system appearance changes.
Unavailable browser storage falls back to System at startup; theme changes still
apply for the current page when their preferences cannot be persisted.

Adapt direct-body layout selectors to the Solid mount structure, scope field-specific
alert visibility rules, and extend reduced-motion handling to all animations. Preserve
the semantic design approach; avoid introducing a CSS framework by default.

Shared storage helpers automatically prefix app keys and implement app-only deletion.
Theme choices are app-specific. Apps host the shared native Settings dialog,
with keyboard focus management and Escape dismissal, in their own navigation.
The browser-safe `@repo/shared/navigation` SidePanel provides a native modal drawer
below 1280px and a nonmodal 240px desktop column. Apps own navigation content.
Desktop collapse is remembered under the app-prefixed `side-panel` preference;
mobile starts closed. Native focus containment, Escape and backdrop dismissal
restore focus to the toggle. Resizing changes modes without persisting mobile state.
The outlined toggle morphs between burger and X, respecting reduced motion;
the separate drawer close button appears only on mobile.
The Custom option edits background/foreground colors and selects a local font stack
(system sans-serif, serif, or monospace). Changes preview immediately and save as
validated preferences under the app storage prefix. Preset hex shorthand from production
CSS minification is expanded to six digits when initializing the color inputs. Older color-only preferences
keep their colors and use system sans-serif. Foreground covers text,
borders, and button fills; button text uses the background color. Native controls get
a light/dark color scheme derived from the custom background. Preset selection removes
custom color/font inline overrides; saved customization remains available for later use. Direct `localStorage.clear()` is forbidden in app code.
Prefixes prevent collisions but do not isolate same-origin apps from each other.

## Compose, production, and migrations

One Compose stack has a migration step and one application container, sharing a
persistent `sqlite-data` volume at `/data`. The image includes the shared backend,
all compiled frontends, and its native SQLite driver. No database service, password,
or connection pool is needed. Adding a persisted app creates another file within this volume.

Coolify uses the Git repository's Docker Compose build pack with `compose.yaml`.
Its proxy routes one HTTPS domain to `application` on internal port 3000; the
production definition does not publish a host port. The backend uses the runtime
`SERVICE_URL_APPLICATION` supplied by Coolify as its canonical origin; outside
Coolify or when the generated value is empty it uses `APP_ORIGIN`. This avoids an alias resolving to the production URL
in a preview. The selected value must be one HTTP(S) origin matching the browser
exactly; malformed generated URLs fail startup rather than falling back. Request
headers and Coolify's comma-separated domain list do not set the trusted origin.
The development override publishes an allocated loopback port. See the README for the one-time Coolify configuration.

Successful migration completion gates startup. The server opens only existing
files, and readiness checks every file against its own migration history. Failed
migrations block startup; each file's SQL migrations are transactional. Commit and
review SQL migrations; never use automatic schema push in production. Compatible
migration sequencing still matters; rolling back an image does not roll back data.

Run one backend instance with local persistent storage. Keep transactions short;
SQLite serializes writers per file while WAL lets reads proceed alongside writes.
The application database folder is owned by the same non-root user in development
and production. Development startup repairs ownership on container volumes only.

Backup/restore must cover auth and all app files coherently. Stop the stack for an
offline backup of the whole volume; copying a live main file alone can omit WAL data.
A documented and tested automated backup/restore procedure remains a later milestone.

## Worktree development

Each checkout runs an independent full stack. The development entry point derives
a stable ID from the canonical checkout path, allocates available host ports, and
prints its URL. Local runtime settings are ignored, never committed.

- Unique Compose project ID, network, volumes, and database per worktree.
- No fixed container names or globally named volumes.
- Isolated node_modules links, build outputs, caches, test state, and configuration.
- The package manager's immutable dependency store may be shared.
- SQLite files stay on a per-checkout Docker volume, separate from source bind mounts.
- Different host ports isolate browser storage; cookies need distinct worktree names
  because cookies are not port-scoped.
- Pass the runtime origin into auth and development proxy/HMR configuration.
- App frontends reload through Vite middleware on the backend port; backend
  imports are watched by tsx. Polling supports Docker bind mounts on macOS.
- Stop commands affect only the current checkout and preserve its database.

Use the same migrations and database conventions locally and in production. The
development Compose override adds source mounts and hot reload.

## Avantaĝo

[Avantaĝo](../apps/avantago/docs/architecture.md) is a browser-only table-tennis
Vorgabe calculator at `/avantago/`. Its registry entry adds common hosting and
builds without API routes, a database or deployment configuration changes.

## Retired apps

Observo is removed from hosting, APIs, database registration and migration runs.
The production image no longer includes Playwright or Chromium; browser tests use
host/CI tooling. Existing Observo database files are not opened or deleted.
