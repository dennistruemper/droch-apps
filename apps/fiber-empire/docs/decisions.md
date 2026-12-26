# Fiber Empire decisions

## Requested scope — 2026-12-26

The owner asked for a 3D browser version of their own wool idle game in this
repository, and chose:

- A living farm diorama with the original idle gameplay, not a walkable farm.
- English.
- A fresh start: saves of the original at `fiber-empire.droch.dev` are not imported.
- Models that can be replaced by high-quality ones later.
- Several models per animal, used at random.
- A layout that looks great on the open iPhone Duo.

Proposed defaults the owner did not object to:

- A browser-only app at `/fiber-empire/`. The original stays online unchanged.
- The original prices, rates, 20 upgrades and 57 achievements.
- Three.js, as nothing in the repository rendered 3D.
- Low-poly models built in code, with the original artwork as shop icons.
- A limit on visible animals, with a badge for the total.

Implementation choices, adjustable:

- Shop and stats are tabs beside the farm (below it on phones), so the farm stays visible.
- The app has its own light and dark themes, `meadow` and `meadow-night`; dark themes
  turn the farm to night.
- Saves every five seconds instead of the original's thirty.

## Animal styles — 2026-12-26

The owner asked for more detailed animals that walk around and eat grass, saw four
versions, and chose to keep all four behind a setting. Naming and defaults, adjustable:

- The setting is called "Animal style", with Paper (default), Natural, Knitted and
  Storybook.
- The choice is a device preference: it applies at once, without a reload, and resetting
  the game keeps it.
- All styles share one herd and one cast. The cost is that a new animal or accessory has
  to be made four times.
