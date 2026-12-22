# Implementation plan

Milestones 1–5 have implemented gameplay/account slices; verification details are recorded below.
Account lifecycle operations and deployment recovery work remain pending. See [architecture](architecture.md) and
[decisions](decisions.md).

## 1. Foundation — implemented

- Add mise pins for Node and pnpm, workspace manifests, and the lockfile.
- Create one package per app plus server composition and shared modules.
- Configure strict TypeScript, Solid 2 compilation, Oxlint, Oxfmt, and Vitest.
- Collect V8 unit/integration and Istanbul browser coverage, with separate CI artifacts
  and a native changed-file report. Enforce 90% combined Vitest/browser changed-line
  coverage on PRs with diff-cover; historical test-gap analysis remains optional.
- Add explicit exports and resolved module-boundary enforcement.
- Add root commands for development, checks, tests, builds, and migrations.
- Integrate Drochsign after deciding how to consume and update it.

Acceptance: type checking and builds pass; forbidden import fixtures fail, including
relative paths that bypass module APIs, client-to-server imports, and imports
into the client from domain, contracts, or server code within an app package.

## 2. Runnable shells and isolated development — implemented

- Build frontend shells at `/poker/` and `/vortoj/` with a shared typed registry.
- Create the Hono composition server, static serving, and scoped SPA fallbacks.
- Add SQLite/Drizzle per app and auth, migration execution, production Compose, and dev overrides.
- Add worktree-specific resource IDs, port allocation, cookies, and startup URLs.
- Match tool versions between development, CI, and Docker.

Acceptance: production image and local hot reload work. Two worktrees run at once
without sharing databases, sessions, ports, outputs, or cleanup scope. Restarting
one leaves the other functional. Failed migrations block startup. API and asset
404s are not converted into SPA HTML.

Verification: strict type checking, Oxlint, formatting, and 35 tests pass, including SQLite file isolation, persistence, foreign keys,
transaction rollback, migration reruns, and readiness. The
forbidden-import tests run the actual Oxlint rule, including type-only imports,
re-exports, dynamic imports, require, relative bypasses, and client/server boundaries.
The production image bundles the backend and includes its platform-specific SQLite native driver. Playwright
checks both development and production shells, app-specific themes, navigation,
and API/asset 404s. Frontend/backend reload and concurrent-checkout isolation are
verified manually. A deliberately failed migration leaves the application unstarted;
reapplying the production migration is safe. CI configuration is added; the hosted run has not happened yet.
Auth/session isolation is covered with real server-side sessions and independently named cookies.

## 3. Poker vertical slice — implemented

App scope, acceptance criteria and historical verification are recorded in
[Poker's implementation status](../apps/poker/docs/implementation-plan.md).

## 4. Custom email-code accounts — implemented

- Shared in-process auth API: request, verify, session lookup, and logout.
- Keyed code digests, atomic one-use consumption, expiry, attempt/resend limits;
  hashed random session credentials and origin-protected HttpOnly cookies.
- Separate no-op local mail implementation; local/test code `9999`. Preview Mailtrap
  delivery still uses `9999`; production delivers random six-digit codes.
- Explicit runtime auth mode, sender/token configuration and optional Mailtrap Sandbox.
- Accounts are created on first successful verification. No password functionality.

Remaining: account deletion/email-change policy and coordinated app-data cleanup.
Real Mailtrap delivery needs credentials and sender verification in Coolify.

## 5. Vortoj gameplay — implemented

App scope, acceptance criteria and historical verification are recorded in
[Vortoj's implementation status](../apps/vortoj/docs/implementation-plan.md).

## 6. Deployment verification and future-app workflow

- Keep extending the implemented scoped CI/browser checks as apps grow.
- Document the one-time Coolify/domain/Mailtrap setup, backups, and restore procedure.
- Add a small app scaffold command using the chosen package layout and registry.
- Verify a temporary third app builds and mounts without Compose, DNS, or Coolify edits.
- Verify streaming and reconnect through the production proxy.
- Preview server startup selects the runtime generated service URL before a stale
  saved production origin; a Compose-only mapping did not fix hosted room creation.
  Configuration tests cover preview, production, local fallback, missing/empty and
  invalid service URLs. The production image passes all nine browser checks; with
  a stale production APP_ORIGIN and a preview SERVICE_URL_APPLICATION, it creates
  rooms and accepts votes for the preview origin while rejecting production and
  foreign origins. Verify room creation on the redeployed hosted preview.

Acceptance: one deployable Compose stack, tested recovery, reproducible tool versions,
and documented app creation requiring only repository changes and deployment.

## Main branch protection — active

Applied the [Protect main ruleset](repository-protection.md) in GitHub and verified
the active branch rules through the API. Required CI is `foundation` from GitHub
Actions; branches must be current and review conversations resolved. No bypass
actors, force pushes or branch deletion. The payload is recorded in
`.github/rulesets/main.json`; ongoing policy changes require updating both GitHub
settings and repository documentation.

## Other app implementation status

- [Avantaĝo](../apps/avantago/docs/implementation-plan.md)

- [Schlezaz](../apps/schlezaz/docs/implementation-plan.md)
- [Enigmo](../apps/enigmo/docs/implementation-plan.md)

- [Kunludo](../apps/kunludo/docs/implementation-plan.md)
- [Vigla](../apps/vigla/docs/plan.md): remaining work; finished reviews in
  [its review record](../apps/vigla/docs/reviews.md).

## Shared system appearance — implemented

All six app definitions declare light/dark defaults. Shared AppAppearance applies
system appearance on startup and live changes, while preserving explicit stored
choices. Existing Settings pickers offer System to resume automatic selection.
Custom palette/font handling and app-scoped preferences remain central.

## Anti-slop lint adoption — implemented

- Vendored rules are integrated with the existing Oxlint checks.
- After architecture review, nine generic rules remain enabled; see decisions.md.
- Applied readable-spacing autofixes; existing source changed only in whitespace
  during that step. No spacing violations remain after formatting.
- Resolved all 39 assertion diagnostics through runtime narrowing, schema parsing,
  `satisfies`, typed browser hooks, and specific comments for necessary casts.
- `pnpm check` passes type checking, lint, formatting, and all 145 tests. The
  production build passes. All 28 Chromium browser tests pass against a separate
  local server/database (25 initially, then three requiring local auth metadata).
  The attention-mode experiment also passes a separate strict TypeScript check.

The initial full-ruleset scan of committed base `2848478` reported 1,449
diagnostics, including 1,362 spacing findings. That selected anti-slop configuration reported zero diagnostics across 81
scanned files before the additional checks below were enabled. The original checkout's
uncommitted work is outside this scan. Deployment was not performed.

## Additional Oxlint checks — implemented

- Activated all eleven recommended checks and type-aware linting, retaining the
  correctness category and its typed/Vitest defaults.
- Resolved all 36 diagnostics from the initial expansion scan.
- Union switches enumerate every message variant explicitly. Existing tests
  preserve pending-state guards, late-response rejection, and immutable updates.
- DOM adapters launch async operations explicitly; the existing error-handling
  paths remain in their effect functions. Narrow FormData and FileReader values
  before text use, bind browser-stub methods, and type test mocks.
- Test assertions specify errors and sort semantics; delayed mail failures are
  captured immediately and asserted after the race is triggered.
- Full pnpm check passes type checking, lint, formatting, and all 145 tests. The
  production build and a separate strict attention-mode experiment type check
  also pass. All 28 Chromium browser tests pass against fresh isolated local
  databases, including recovery, stale responses, and pending-state guards.

The existing CI pnpm check command includes the new rules automatically.

## PR integration on current main

Rebased the lint changes onto main `678167e`, preserving its shared account naming,
app appearance defaults, half-point Poker option, and added apps. Applied the
same lint policy to that complete tree, including explicit message cases in
Kunludo/Schlezaz and narrow typed browser/store seams in Observo tests.
`pnpm check` passes with zero lint findings and 234 tests across 30 files; the
production build passes for all registered apps. All 47 browser checks were
verified (46 in the full suite, followed by the corrected calendar-race check).

## Observo removal — 2026-11-19

Removed the app, API, scheduler, migrations and runtime browser dependencies.
Existing deployed data files remain untouched. `pnpm check` passes type checking,
lint, formatting and 213 tests across 24 files; the production build passes for
Kunludo, Poker, Vortoj, Schlezaz and Enigmo. All 45 browser checks pass against
the isolated local production build. Five real browser flows pass on PR 18’s HTTPS
preview: Enigmo puzzle/reload, Poker private voting/reveal/reconnect, Schlezaz draws,
Vortoj accounts/private racks/word voting, and Kunludo accounts/teams/calendar import.
Preview health and remaining app APIs return 200; Observo paths return 404 and its
landing-page entry is absent. The production-image CI workflow also passes.

## Unicorn lint review — implemented

Enabled 22 explicitly selected built-in Unicorn checks. The complete
[rule catalog](unicorn-lint-policy.md) explains 116 disabled registered rules
and 247 additional upstream names unavailable in the pinned Oxlint version.
Registry-drift checks require reviewing additions on tool upgrades; actual-linter
fixtures cover listener cleanup, array reference sharing, invalid fetch options,
recursive accessors and message origins, plus allowed model conventions.
`pnpm check` passes with 224 tests. No application behavior or runtime dependency
changes; the one applicable allocation finding in a test helper uses `findLast`.

## Shared SSE lifecycle — implemented

Poker, Vortoj and Kunludo reuse `@repo/shared/events` for transport cleanup,
timers, cancellation, abort races, response headers and shutdown. App-specific
authorization, wire frames, intervals and backpressure policies remain local.
Shared lifecycle tests cover pre-aborted requests, synchronous setup aborts,
subscriber/send failures and idempotent cleanup; app integration regressions
continue to cover private snapshots and session/membership changes.

## Renovate dependency updates — configured, activation pending

Repository configuration and [setup instructions](dependency-updates.md) cover
npm/pnpm, mise, Docker and GitHub Actions, including the pnpm installation inside
the Dockerfile. Remaining owner setup: merge the PR, enable the hosted Renovate
GitHub app for this repository, inspect its dashboard and verify the first update
PR's lockfile and full Check workflow. No hosted run is claimed yet.

## Initial axe accessibility audit — 2026-11-22

Added `pnpm test:a11y` with a separate Playwright configuration. All 69 scans
completed across 33 tests and three profiles: 19 tests passed and 14 failed on
unsuppressed accessibility assertions. There were 38 scans with findings and
seven distinct axe rule IDs, including repeated manifestations of shared issues.
See [the report](accessibility-report.html) for evidence and reproduction steps.

Remaining: fix contrast in Vortoj, Enigmo and Kunludo; align Vortoj control names
with visible labels; repair shared desktop banner semantics, Kunludo account
landmarks and mobile headings. Review axe incomplete results manually, extend
keyboard/screen-reader coverage and decide when to add the accessibility suite
to the required CI gate. No UI fixes or compliance claim are included in this audit.

The existing functional test discovery remains 45 tests. Type checking, lint,
formatting, 245 unit tests and the production build passed for the tooling change.

## Full-opacity text — 2026-11-22

Removed static text fading in the shared Drochsign integration and app overrides;
size and weight retain hierarchy, placeholders use italics and disabled labels
stay readable with dashed borders. The upstream stylesheet remains unchanged.
All 69 follow-up axe scans completed with zero color-contrast violations.
The separate accessibility suite still fails on the remaining button-name,
landmark and heading issues; these markup fixes were not included. See the
[follow-up report](accessibility-contrast-update.html).
Type checking, lint, formatting, 245 unit tests, all 45 functional browser checks
and the production build passed.

## Axe CI reporting — 2026-11-22

The Check workflow now runs the complete axe suite in explicit local-auth mode
on PRs and pushes to main. Its separate step is non-blocking while the remaining
button-name, landmark and heading findings are unresolved. Failures produce a
warning/job summary; report artifacts retain the HTML report, raw results,
screenshots and traces for 14 days. Promotion to a blocking gate remains pending.

## Blocking accessibility checks — 2026-11-22

Resolved all confirmed axe findings: shared menu banner semantics, Kunludo
account landmarks and visible planner headings, and Vortoj score/tile/submit
control names. Updated browser locators and the old no-heading assertion to match
the accessible interface; preserved the account layout after its semantic change.
All 33 accessibility tests and 69 scans pass with zero violations and no skips.

Removed `continue-on-error` from the axe CI step. Violations or audit errors now
fail Check; report upload, summary and stack cleanup still run after failure.
The [current report](accessibility-results.html) links the two historical audits.
Manual assessment of incomplete results and untested states remains separate.

Type checking, lint, formatting, 245 unit tests and the production build pass.
All 45 distinct functional browser flows were verified: 44 passed in the final
full run, followed by the corrected joker-tile locator's mobile flow passing a
targeted rerun. No application changes were required for that locator correction.

## Parallel browser validation — 2026-11-23

Functional browser coverage and axe now run in one native parallel group after
stack startup, with sibling output directories and cleanup after both complete.
Compare measured CI timings with sequential run 45080676751 (4m 39s total);
record the run links and results in PR #29.

## Visible CI jobs — 2026-11-23

Split checks into named jobs with independent quality/unit/image work, parallel
functional and axe runners sharing one image artifact, a separate changed-line
coverage job and a final required `foundation` gate. Preserve reports and cleanup.

Local verification: actionlint and `pnpm check` pass (293 tests); the instrumented
production image builds and the workflow export/load/retag commands pass. All 48
functional browser tests and 33 accessibility tests pass without retries. The final
gate passes exhaustive checks of 2,048 combinations of PR/push dependency results.
The changed-line gate passes with fresh reports and no measured executable diff.
The disposable test stack was cleaned up.

Remaining: verify the hosted graph, image transfer, coverage comments and aggregate
status on a PR; compare total timings before claiming a performance improvement.
This supersedes the shared-stack parallel step arrangement above.

## CI setup overhead — 2026-11-23

Measured the initial split at 5m09s versus a neighboring PR's 4m00s. Removed the
image job's host Node/pnpm setup and install (10s measured) and the coverage job's
Node/pnpm setup and install (11s measured). The Docker build installs its own tools;
the coverage gate uses shell/Python directly. Browser installation and image
download now overlap. Retain all named jobs and gates. Remaining: measure the
updated hosted run, accounting for functional-suite runtime variation.

## Bun migration

Decided 2026-12-22 (see [decisions](decisions.md#bun-toolchain-and-runtime--2026-12-22)).
Evidence and prototypes are on the local `bun-eval/*` branches, with a report per
thesis in `docs/bun-eval/`. Pin Bun exactly (1.5.0) in `mise.toml`. The migration
lands as one PR. Each step below is one commit in this order, so failures can be
traced. Only the final state has to pass the full CI, the changed-line gate and one
complete regression run.

1. **Package manager** (from `bun-eval/install`). Node stays the runtime.
   - Replace `pnpm-lock.yaml` and `pnpm-workspace.yaml` with `bun.lock` and
     `package.json` workspaces, using the isolated linker.
   - `bunfig.toml`: `[install] minimumReleaseAge = "3d"`, with the current excludes.
   - `trustedDependencies` replaces `allowBuilds`. A CI step fails when
     `bun pm untrusted` lists packages whose scripts were blocked.
   - Dockerfile: replace the `pnpm fetch` layer with a stage that copies the
     manifests, so new apps still need no Dockerfile change. Install with
     `--backend=hardlink`.
   - Scripts, CI and tooling use `bun run` and `bun ci`. Add `bun` to Renovate's
     `enabledManagers`.
   - Proposed default: Renovate does not automerge Bun version bumps, because one
     bump changes every tool.
2. **Format, lint and typecheck** (from `bun-eval/format`, `lint`, `typecheck`).
   - `bun fmt` with `[fmt] flavor = "oxfmt"` and the current ignore list. Remove
     `oxfmt` and `.oxfmtrc.json`.
   - `bun lint` reads `.oxlintrc.json` and loads both JS plugins. Remove `oxlint`
     and `oxlint-tsgolint`; keep `@oxlint/plugins` for the vendored plugin. Measure
     default threads on Linux CI (the oxc#20331 pin) before dropping `--threads=1`.
     Port `boundaries.test.ts` and `unicorn.test.ts`; Bun's rule list needs a
     larger `maxBuffer`.
   - `typecheck` becomes `bun check --no-script`, because the plain form recurses
     into `bun run check`. This moves TypeScript to 7.1. Remove `typescript` once
     nothing else needs it; Valibot's optional peer may need an override.
3. **Tooling and bundling** (from `bun-eval/tooling-bundling`).
   - Run tooling scripts with `bun` instead of `tsx`. `Bun.build` replaces esbuild
     in `tooling/build.ts`, including the service worker build.
   - `dev:server` uses `bun --watch`, with the explicit exit after shutdown. Host
     edits may not reach the watcher in the Colima container; restarting the dev
     server is the documented fallback.
   - `tsx` and esbuild remain only as transitive dependencies of drizzle-kit.
4. **Test runner** (from `bun-eval/test-runner`).
   - `bun test` replaces Vitest and `@vitest/coverage-v8`. Add a `bunfig.toml`
     `[test]` preload that compiles Solid JSX, and exclude the Playwright specs.
   - Add a coverage test that imports every source module, so untested files appear
     in Bun's LCOV. Keep a list of the exclusions.
   - The changed-line gate merges Bun LCOV with browser LCOV. Bun reports lines and
     functions only; rework the PR coverage comment.
5. **Runtime** (from `bun-eval/runtime-compile`).
   - `bun:sqlite` with `drizzle-orm/bun-sqlite` replaces better-sqlite3. Remove the
     dual-driver path and migrate the tests that use the raw better-sqlite3 client.
   - `Bun.serve` replaces `@hono/node-server`. SSE responses disable the 10 s idle
     timeout.
   - One executable entry provides `server`, `migrate` and `healthcheck`. The
     production stage builds `bun build --compile --aot --trim` and ships it with
     the frontend assets on a slim Debian base. Compose uses the new healthcheck
     and migrate commands.
   - CI runs the Playwright and accessibility suites against this production image.
     Remove python, make and g++ from the image build.
6. **Remove Node.**
   - Drop Node from `mise.toml`, CI and `engines`, once Playwright, Vite and
     drizzle-kit run on Bun.
   - Update architecture, README, dependency-update docs and app docs. Replace the
     transition note in AGENTS.md with the final constraint.
