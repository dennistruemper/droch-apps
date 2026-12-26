# Fiber Empire contributor and agent instructions

The [root instructions](../../AGENTS.md) also apply, including to
`e2e/fiber-empire.spec.ts`.

- Browser-only 3D idle game with a story at `/fiber-empire/`, in English and German; no
  accounts, API or database.
- The mood is warm and cozy: nothing is lost, nobody is angry for long, no timers that
  punish. Write new letters and steps in that voice, short and a little dry.
- Every text a player sees or hears is a `Localized` with both languages next to each other.
  Write natural German with "du", not a literal translation, and use the terms of
  [the glossary](docs/decisions.md#german--2026-12-26). Never store a translated text in the save.
- The player must never be forced to watch the screen. Coats, crops, treats and the workbench go
  on while the page is closed, always up to a limit, so waiting has an end.
- Every story step must be reachable with what the player has learned by then.
  `farm.test.ts` plays the whole story and checks its length.
- Everything in the game must work without the 3D view: keep the gather button and
  the panels as ordinary HTML, and keep `src/domain` free of Three.js.
- A player can hide the gather button. It must still appear on keyboard focus and when
  the 3D farm is unavailable.
- Import Three.js only below `src/client/scene/`. That folder loads on demand.
- Models are replaceable: the scene asks `models.ts` for a model by ID and must not
  depend on how it was made. Read
  [replacing a model](docs/architecture.md#replacing-a-model) first.
- Animal styles share one herd. Keep behaviour in `scene/herd.ts` and let a style only
  draw it; a new character needs a body in every style. Read
  [animals and their styles](docs/architecture.md#animals-and-their-styles) first.
- Respect reduced motion in every new animation.

- CI draws the 3D farm without a graphics card. Browser tests of the panels alone use
  `withoutFarm`; keep the farm in tests that need it and give those a small window.

See [architecture](docs/architecture.md), [decisions](docs/decisions.md) and
[implementation status](docs/implementation-plan.md).
