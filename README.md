# droch-apps

A greenfield monorepo for hobby apps: independent Solid frontends, one modular
TypeScript backend, and one Docker Compose deployment in Coolify.

The first apps are account-free scrum poker and Vortoj, an account-based word board
game. Vortoj supports playing together or taking turns days apart,
without a turn deadline.

## Project documentation

- [Architecture](docs/architecture.md): stack, boundaries, deployment, and development.
- [Decisions](docs/decisions.md): agreed choices and their rationale.
- [Implementation plan](docs/implementation-plan.md): milestones and verification.
- [Agent instructions](AGENTS.md): shared rules and routing to app-specific guidance.

## Apps

Product rules, app architecture and implementation status live with each app:

- [Poker](apps/poker/AGENTS.md): account-free planning poker.
- [Vortoj](apps/vortoj/AGENTS.md): multiplayer word board game.
- [Schlezaz](apps/schlezaz/AGENTS.md): random-choice generator.
- [Enigmo](apps/enigmo/AGENTS.md): code-based anagram puzzles; see its [authoring guide](apps/enigmo/README.md).

- [Kunludo](apps/kunludo/AGENTS.md): team schedules and player availability across clubs.
- [Vigla](apps/vigla/AGENTS.md): offline-first movement and strength goals with test
  days, installable as a PWA.

## Local development

Install [mise](https://mise.jdx.dev/). The local macOS setup uses Colima for Docker.
Start Colima if it is stopped, then run:

```sh
colima start
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm dev
```

`pnpm dev` builds the application image, initializes/migrates the SQLite files, and starts the backend with
frontend hot reload, waits for readiness, and prints the URL. Visit `/poker/` or
`/vortoj/`. All apps use one backend and port. Generated configuration
stays in ignored `.local/dev/`; nothing needs copying from `.env.example` locally.
With mise shell activation, the `mise exec --` prefix is unnecessary.

Run the same commands in another Git worktree for an independent stack. Checkout
paths determine Compose projects, volumes, networks, and session-cookie
names; host ports are allocated at startup. Container dependency volumes are
separate from host dependencies and from other checkouts. `pnpm dev:stop` stops only
the current checkout and preserves its database files. `pnpm dev:logs` follows its logs.

| Command            | Purpose                                                                             |
| ------------------ | ----------------------------------------------------------------------------------- |
| `pnpm check`       | Type check, lint including import boundaries, format check, unit/integration tests  |
| `pnpm format`      | Format repository sources and docs                                                  |
| `pnpm build`       | Build every frontend (and Vigla's service worker), the backend and migration runner |
| `pnpm test:e2e`    | Browser checks, including two-player poker and Vortoj, against the current URL      |
| `pnpm db:generate` | Generate SQL migrations for all databases; optionally pass an app ID                |
| `pnpm db:migrate`  | Apply each database’s migrations under `DATA_DIRECTORY`                             |

For browser tests, first run `pnpm exec playwright install chromium`, or use
`PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` with installed Chrome. Set `TEST_BASE_URL`
to test another running deployment. The GitHub workflow runs checks, builds the
production image, and runs browser checks against that image using the production
Compose migration gate and a disposable test database. The existing worktree identity
tests remain part of `pnpm check`. `jdx/mise-action` installs and
caches the Node and pnpm versions declared in `mise.toml`.
Each PR update runs the workflow once. Push checks run only on `main`, including
merges; a newer run cancels an unfinished run for the same PR or branch.

Oxlint's custom boundary rule currently triggers an [upstream Linux allocator
bug](https://github.com/oxc-project/oxc/issues/20331) on small Docker VMs. Run
`pnpm check` on the host or a suitably provisioned CI runner; image builds run type
checking and compilation separately. The rule is enforced by host/CI checks.

## Test coverage

`pnpm test` runs unit/integration tests without coverage. `pnpm test:coverage`
runs the same suite with V8 coverage and writes an HTML report to
`coverage/full/index.html`, LCOV to `coverage/full/lcov.info`, and totals to
`coverage/full/coverage-summary.json`. `pnpm check` includes this coverage run;
CI publishes the reports as the `vitest-coverage` artifact for 14 days, including
reports produced when tests fail. CI also publishes readable coverage tables in the
Actions job summary and updates two named PR views for each suite (Vitest and
browser): `all` lists every reported file in a collapsed table; `changes` shows
only files changed in the PR, expanded by default. Both sort files by lowest
branch coverage first and link to source. The overall totals are identical between
views: `file-coverage-mode` filters the file table, not the measured code or totals.
Changed-file coverage is not coverage of only changed lines. Long lists of uncovered line links stay
in the downloadable HTML reports so comments remain compact. Fork and Dependabot PRs use
job summaries without comments because their tokens are read-only. Full HTML
artifacts remain available for deeper inspection.

Coverage includes app, server, shared and tooling source files, including files
never imported by tests. Test files and type declarations are excluded. These
reports measure Vitest execution only; the separate Playwright reports do not
contribute to these totals. Frontend views exercised only in Playwright therefore appear
uncovered. Overall percentages remain informational; the changed-line gate below
combines execution from both suites.

`pnpm test:coverage:changed` runs the full suite and limits its report to files
with staged or unstaged changes, under `coverage/changed/`. To compare with a
branch or commit instead:

```sh
git fetch origin main
pnpm test:coverage --coverage.changed=origin/main --coverage.reportsDirectory=coverage/changed
```

The reference must exist locally. For a PR, use its merge-base commit with the
target branch to focus on the PR's changes. This is **whole-file coverage for
changed files**, not a percentage for only added/modified lines. It also differs
from `vitest --changed`, which selects related tests. The gate below uses
[diff-cover](https://github.com/Bachmann1234/diff_cover) for exact changed-line
coverage. Teamscale's historical test-gap analysis additionally tracks changes and
test execution over time; that history is not collected here.

See [Vitest coverage options](https://vitest.dev/config/coverage#coverage-changed).

### Changed-line gate

PRs require **90% coverage of added or modified executable lines**. CI compares
against the merge base with the PR target SHA using full Git history, inside the
required `foundation` check. Main pushes still run tests and reports; the PR gate
is skipped because there is no PR target. A PR with no changed executable lines passes.

The gate reads both full LCOV files. It counts a source line once and treats it as
covered if **either** Vitest or Playwright executes it. This is one unified changed-line
result, without averaging suite percentages or adding their hit counts. It does not
combine branch/function/statement totals: V8 and compiled Solid instrumentation have
different locations and populations. Overall suite reports stay separate.

Local verification (Python 3.11+ with venv/pip is required):

```sh
git fetch origin main
pnpm check
# Generate fresh browser coverage against the instrumented stack as shown below.
pnpm test:coverage:gate origin/main
```

Pass the actual target branch/ref for other PR bases. The local command includes
staged, unstaged and untracked changes; both coverage reports must match the current
sources. Missing reports, an unavailable base or tool/report errors fail the command.
The tool installs into `.local/coverage-gate/` using pinned versions and SHA-256 hashes
in `tooling/coverage-gate-requirements.txt`; Python is development-only.

`coverage/patch/summary.txt` lists uncovered changed lines. Markdown and JSON details
are beside it. CI publishes the unified result in the Actions job summary and retains
the `changed-line-coverage` artifact for 14 days, including on threshold failure.
The existing PR comments continue to show suite-specific `all` and `changes` views;
the latter are whole changed files, not the gate's changed-line percentage.

Fix a failing gate with tests that assert behavior and relevant failure/recovery
paths. Do not lower the threshold or add source exclusions to bypass it without an
explicit owner-approved policy change. This is a minimum for changed lines, not a
promise of branch coverage, assertion quality, or no decrease relative to historical
coverage. See the contributor instructions in `AGENTS.md`.

### Browser coverage

Functional and accessibility suites inherit explicit `retries: 0` and
`failOnFlakyTests: true`. A failed attempt fails the run; do not enable reruns to
mask flaky tests. Fix the underlying product or synchronization issue.

The test image (`pnpm test:image`) includes Istanbul counters and frontend source
maps. Ordinary production image builds do not enable instrumentation. Start the
test stack as usual, then run the browser coverage command against its URL:

```sh
pnpm test:image
pnpm test:stack
set -a
. .local/test/browser.env
set +a
pnpm test:e2e:coverage
pnpm test:stack:stop
```

The report is `coverage/browser/index.html`, with `lcov.info`,
`coverage-final.json` and `coverage-summary.json` alongside it. CI uploads the
`browser-coverage` artifact for 14 days, including reports from failed tests.
Raw snapshots are isolated under ignored `.local/browser-coverage/` and cleared
before each coverage run. Collect only one browser coverage run per checkout at a time.
For a local host build, use `BROWSER_COVERAGE=1 pnpm build` before starting the
bundled server. Coverage against a development server requires starting that server
with `BROWSER_COVERAGE=1` too. Missing instrumentation causes report generation to fail.

All browser specs import `test` and `expect` from `e2e/fixtures.ts`. The fixture
captures explicitly created multiplayer contexts as well as the default page;
it saves counters before explicit navigation/reload/close and on pagehide. Keep
using the fixture for new specs. Counters are cumulative snapshots: hit counts are
not a performance or invocation-frequency measurement.
Per-tab session storage carries pagehide snapshots across same-origin document
navigation; the fixture captures the native storage methods before tests simulate
storage failures.

Browser percentages cover instrumented modules loaded by the suite. They do not
include backend code or frontend modules never loaded by a page. Keep the broad
Vitest report alongside this report to see source files without Vitest coverage;
do not average the two percentages or compare their totals directly. Istanbul
instruments Solid's compiled output and remaps locations to TS/TSX; compiler-generated
branches/functions can affect the reported counts.
`unobserved-sources.json` lists candidate frontend source files absent from the browser
report, including modules eliminated from frontend bundles or used only on the server.

Both reports expose line, statement, function and branch coverage. Prioritize
branches for error handling and state transitions, functions for adapters never
called, and lines/statements for locating missing execution. None measures every
combination of boolean conditions, meaningful assertions, or all asynchronous
interleavings; those need targeted behavior and concurrency tests. Mutation testing
is a separate way to evaluate whether assertions detect incorrect behavior.

## Production deployment

`compose.yaml` builds one application image and runs a one-shot migration service
before starting the backend. Both use one persistent `sqlite-data` volume mounted
at `/data`; each module owns a separate file inside it. No database server or database
password is needed. Use the Git repository's **Docker Compose** build pack in Coolify;
the Dockerfile is built by Compose rather than selected as a separate deployment.

| Coolify setting               | Value                                                  |
| ----------------------------- | ------------------------------------------------------ |
| Branch                        | `main`                                                 |
| Base Directory                | `/`                                                    |
| Docker Compose Location       | `/compose.yaml`                                        |
| Domains for `application`     | `https://apps.example.com:3000` (replace the hostname) |
| Runtime `APP_ORIGIN`          | Optional in Coolify; required for manual deployments   |
| Runtime `SESSION_COOKIE_NAME` | Optional; defaults to `droch_session`                  |

Coolify supplies the runtime `SERVICE_URL_APPLICATION` from the domain configured
for `application`; the backend reads it directly. Outside Coolify, set `APP_ORIGIN`
to the public origin before starting Compose. If an old Coolify configuration still
contains `Set APP_ORIGIN`, that value can be removed: reloading Compose preserves
previously saved variables.

Keep Raw Compose Deployment disabled so Coolify configures its proxy. The domain's
`:3000` suffix selects the internal container port; visitors use normal HTTPS.
Point the hostname's DNS at the Coolify server. Only `application` needs a domain.
Use HTTPS because production guest cookies are Secure. Origin checks use the exact
configured origin, so it must match the public browser origin. In Coolify, the backend
uses the generated runtime `SERVICE_URL_APPLICATION` as its canonical origin;
`APP_ORIGIN` is the fallback for local and manual deployments. The selected value
must be a single HTTP(S) origin without a path, trailing slash, or credentials.

The production definition exposes port 3000 inside Docker without publishing a
server port. The generated development override adds its own loopback port binding.
The named SQLite volume is already declared in Compose; no manual per-app storage
entry is needed. Save the settings and deploy. Check that `migrate` exits with code
0, `application` becomes healthy, and `/health/ready`, `/poker/`, and `/vortoj/` load
over HTTPS. A stopped migration container is expected after successful completion.
Test a room with two browsers to verify streaming through the actual proxy.
These settings follow [Coolify's Docker Compose documentation](https://coolify.io/docs/applications/builds/docker-compose).

New app paths and files require repository changes and a redeploy, with no DNS or
volume configuration.
Only one backend instance is intended. SQLite files live on the server's local volume,
never on a network filesystem or the repository bind mount.

`pnpm db:generate vortoj` generates only the word-game migration history. Without
an argument, it processes auth and every registered app. To migrate outside Docker,
use `DATA_DIRECTORY=.local/data pnpm db:migrate`. Production includes the compiled
SQLite native driver; development images include the tools needed to build it.

For a consistent backup across files, stop the stack before backing up the volume,
and restore the files together. Do not copy only live `.sqlite` files and omit their
WAL data. Automated backup destination and restore verification remain pending.
The former local PostgreSQL container is removed; its volume is preserved. No
application data existed in the scaffold, so no data conversion is needed.

For a local check of the production image:

```sh
pnpm test:image
pnpm test:stack
# Load the allocated test URL:
set -a
. .local/test/browser.env
set +a
pnpm test:e2e
pnpm test:stack:stop
```

Use the installed Playwright Chromium or add `PLAYWRIGHT_CHANNEL=chrome` for local
Chrome. Test images, Compose projects, cookies and ports are scoped to the checkout,
separately from development. `test:stack` starts the already-built image without a
source mount or dependency installation; successful migrations gate startup.
`test:stack:logs` prints migration and application logs. `test:stack:stop` removes
only this checkout's disposable test stack and its SQLite volume. Development data
is preserved. Run `pnpm dev` when changing development tooling to verify startup
and hot reload as well.

Mailtrap delivery needs your credentials and a verified sender. Automated backups and
operational restore verification remain pending.

## Accounts and mail

Local development and the disposable browser-test stack use the second mail implementation:
`AUTH_MODE=local` performs no I/O and sends no email, even if a token is present. Request a sign-in code, then enter **9999**. The UI
explains this test mode. Codes still expire after ten minutes and can be used once.

Set these **runtime** environment variables in Coolify:

| Variable              | Production                            | Preview / test deployment                      |
| --------------------- | ------------------------------------- | ---------------------------------------------- |
| `AUTH_MODE`           | `production` (default)                | `test`                                         |
| `AUTH_SECRET`         | Random secret, at least 32 characters | Separate random secret, at least 32 characters |
| `MAILTRAP_TOKEN`      | Your sending API token                | Your sending API token, or a Sandbox token     |
| `MAIL_FROM`           | Verified sender email address         | Verified sender, or the Sandbox sender         |
| `MAILTRAP_SANDBOX_ID` | Leave unset                           | Optional numeric inbox ID when using Sandbox   |

Generate a secret with `openssl rand -hex 32`. Keep secrets in Coolify, never in Git.
Production sends random six-digit codes through Mailtrap. With `AUTH_MODE=test`, the
code is always **9999**; with a token it is still sent through Mailtrap. Without a token,
test mode sends nothing. On localhost, a missing token automatically selects test mode.
On a public origin, production mode requires mail credentials; otherwise account sign-in
is unavailable while poker keeps working. A token also requires `MAIL_FROM`.

If delivery fails, the application container logs `Mailtrap delivery failed` with
`transport` (`sending` or `sandbox`) and the HTTP `status`, or a `timeout`/`connection`
reason. Provider response bodies, tokens, recipient addresses, and codes are not logged.
A sending token needs Domain Admin permissions for the verified domain used in
`MAIL_FROM`; read-only access cannot send email. Get the domain's sending token from
Sending Domains > Integration > Transactional Stream > Integrate > API, or edit
its permissions under Settings > API Tokens. A Sandbox token needs the matching
`MAILTRAP_SANDBOX_ID`. Sandbox messages appear in Mailtrap,
not in the recipient's real inbox.

Test mode does not verify ownership of email addresses. Use separate preview data;
keep `AUTH_MODE=production` for the real application. `NODE_ENV` stays `production` in
both deployment stages and does not select the code behavior.

First verification creates an account. Display names are visible in rooms; email addresses
stay private. Sessions last 30 days and can be revoked by signing out. Vigla's sync renews
the shared session once less than half of it remains, so regular Vigla use keeps you
signed in in every app. Signing out in any app also tells the other apps' open tabs on
the same origin. Account deletion, email changes, and account recovery beyond requesting
another code are not implemented.

## Preview deployments

Enable previews in Coolify for the GitHub repository. The default URL template,
`{{pr_id}}.{{domain}}`, creates `1.apps.droch.dev`, `2.apps.droch.dev`, and so on
when the production hostname is `apps.droch.dev`.

Create wildcard DNS once so future previews need no new records. For the
`droch.dev` zone in Cloudflare, use:

| Type | Name     | Content                      | Proxy status |
| ---- | -------- | ---------------------------- | ------------ |
| A    | `*.apps` | Coolify server's public IPv4 | DNS only     |

Set any explicit preview records, such as `1.apps`, to DNS only as well; explicit
records take precedence over the wildcard. Coolify handles HTTPS certificates for
each preview. Cloudflare's standard Universal SSL for a full DNS setup covers the
zone root and first-level subdomains, but not deeper names such as
`1.apps.droch.dev`. Keeping preview records DNS only avoids that certificate
coverage issue. See [Cloudflare's SSL limitations](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/).

The server selects its origin at startup from the running container's
`SERVICE_URL_APPLICATION`, falling back to the explicit `APP_ORIGIN` only when the
generated URL is unset or empty. For PR 6, that selects `https://6.apps.droch.dev`
even if the saved `APP_ORIGIN` still contains `https://apps.droch.dev`. Coolify
manages the service URL from the preview domain; do not hardcode a PR number or
replace the generated value.

A dashboard alias such as `APP_ORIGIN=$SERVICE_URL_APPLICATION` is not required.
It was observed resolving to the production URL while the running preview's
`SERVICE_URL_APPLICATION` correctly contained the preview URL. A Compose-only
mapping did not resolve the hosted failure; server-side runtime selection avoids
relying on that alias expansion or Compose preprocessing. Existing explicit production
`APP_ORIGIN` values can remain as fallbacks, and local development continues using
its generated localhost origin. The server validates the final origin at startup.

Keep the application service's internal port at 3000 and redeploy the preview to
apply the server and Compose changes. The startup log `Droch apps listening on …`
shows the selected origin; compare it with the browser origin (scheme and hostname,
without a path, trailing slash, or internal `:3000` port). The raw `APP_ORIGIN`
environment value may still contain the production fallback; use
`printenv APP_ORIGIN SERVICE_URL_APPLICATION` to inspect both inputs.

For preview account behavior, set `AUTH_MODE=test` in the preview runtime variables.
This uses code `9999` with Mailtrap delivery when configured; keep the production
mode separate. No preview-specific `APP_ORIGIN` alias is needed.

The backend validates a single trusted origin. It does not use the comma-separated
`COOLIFY_URL` list, request headers, or wildcard domains to choose that origin.

See [Coolify's preview deployment documentation](https://coolify.io/docs/applications/deployments/preview-deployments).

## Priorities

Type safety, fast feedback, simplicity, and visible side effects, inspired by Elm.
Use TypeScript throughout application code, ordinary functions, and small modules.
TypeScript does not enforce purity; architecture and checks must make effects clear.
