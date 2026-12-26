# Fiber Empire decisions

## Requested scope — 2026-12-26

The owner asked for a 3D browser version of their own wool idle game in this
repository, and chose:

- A living farm diorama with the original idle gameplay, not a walkable farm.
- English. German followed later, see [German](#german--2026-12-26).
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

- The setting is called "Animal style", with Natural (default), Paper, Knitted and
  Storybook. The owner chose Natural as the default.
- At the owner's request, a notification points to the setting when the herd reaches five
  animals of any kind, unless the player has already chosen a style.
- The owner wants the gather button in the middle of the farm, on top of the yarn ball.
  As the ball gathers too, a setting hides the button. It is on by default, and a
  notification points to the setting at 100 clicks unless the player has used it.
- A hidden gather button still appears on keyboard focus, and stays when there is no 3D
  farm, so the game is always playable.
- The choice is a device preference: it applies at once, without a reload, and resetting
  the game keeps it.
- All styles share one herd and one cast. The cost is that a new animal or accessory has
  to be made four times.

## Version 2, a story — 2026-12-26

Producers, projects, upgrades and achievements left little to do but wait and click. The
owner asked for a quest or story line, prompted by the idea of angora bunnies, and chose:

- A warm and cozy mood.
- An idle game must not force anyone to look at the idle screen: wool grows while the page
  is closed, up to a full coat.
- Version 2 replaces the first one. Old saves start the story from the beginning; their
  achievements stay as keepsakes in the Book.

The plan is "The Grand Pattern" in six chapters, one tapestry panel each: sheep, alpacas,
angora bunnies, plant dyes, cashmere goats, and silk with the way home. The owner saw the
first three and asked for the rest.

Implementation choices, adjustable:

- Prices, rates and the catalog of the original no longer apply. Buttons are the only money.
- Animals have names, a favourite treat and a coat. Bunnies are brushed in three strokes, as
  angora bunnies are not shorn here.
- Linnea describes colours instead of naming them. A wrong mixture uses nothing up.
- The silk moths leave their cocoons before the silk is picked, so no moth is harmed.
- The story ends with Nana coming home. The farm, its letters and the market go on after it.
- A letter can always be swapped at no cost, so nobody gets stuck on one.
- The story takes a brisk player roughly 90 minutes without the yarn ball.
- The fiber mill is gone: neighbours and animals carry the story, not factories.

## Normal phones — 2026-12-26

The owner found the farm and the panel both too small on normal phones, while the open
iPhone Duo is very good. Implementation choices, adjustable:

- Phones show either a farm with a larger panel or the whole farm, one tap apart, instead of
  two equal halves. The game starts with the panel, as the story is in it.
- Whether the panel is folded is not saved.
- Larger screens keep their layout.

## German — 2026-12-26

The owner asked for German when the browser's locale matches German, English otherwise, and
a language selection in the settings.

Implementation choices, adjustable:

- Only the browser's first language counts. The choice in the settings wins over it, applies
  at once and survives a reset, like the animal style.
- The title stays "Fiber Empire". People keep their names; animals get German ones.
- These terms are used everywhere:

| English                         | German                         |
| ------------------------------- | ------------------------------ |
| Nana                            | Oma                            |
| farm, barn, pasture             | Hof, Scheune, Weide            |
| tapestry, panel                 | Wandteppich, Bild              |
| painting                        | Gemälde                        |
| buttons (money)                 | Knöpfe                         |
| treats                          | Leckerli                       |
| coat, shear, brush, comb        | Fell, scheren, bürsten, kämmen |
| Craft (section), craft (button) | Werkeln, anfertigen            |
| workbench, pattern book         | Werkbank, Musterbuch           |
| yarn ball                       | Wollknäuel                     |
| granny square, beanie           | Häkelquadrat, Mütze            |
| mittens, striped socks          | Fäustlinge, Ringelsocken       |
| shawl, ribbon                   | Kaschmirtuch, Seidenband       |
| madder, weld, woad              | Krapp, Wau, Waid               |
| shearing barn, yarn shop        | Schurscheune, Wollladen        |
| Biscuit, Pebble                 | Keks, Kiesel                   |
| Duchess, Earl, Pepper           | Gräfin, Baron, Pfeffer         |
| Puff, Nettle, Thimble           | Flocke, Nessel, Fingerhut      |
| Bramble, Professor, Clementine  | Distel, Professor, Clementine  |
