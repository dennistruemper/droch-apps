# Fiber Empire contributor and agent instructions

The [root instructions](../../AGENTS.md) also apply, including to
`e2e/fiber-empire.spec.ts`.

- Browser-only 3D idle game at `/fiber-empire/`, in English; no accounts, API or database.
- Prices, rates, upgrades and achievements come from the owner's original Fiber Empire
  (`dennistruemper/fabric-empire`). Do not rebalance them without the owner.
- Production runs only while the page is open. There is no offline income.
- Everything in the game must work without the 3D view: keep the gather button and
  the shop as ordinary HTML, and keep `src/domain` free of Three.js.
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

See [architecture](docs/architecture.md), [decisions](docs/decisions.md) and
[implementation status](docs/implementation-plan.md).
