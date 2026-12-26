# Fiber Empire architecture

| Part                          | Responsibility                                                      |
| ----------------------------- | ------------------------------------------------------------------- |
| `src/domain/goods.ts`         | Animals, materials, crops, dyes, recipes and neighbours             |
| `src/domain/story.ts`         | Chapters and steps, each with one task                              |
| `src/domain/letters.ts`       | What neighbours may ask for                                         |
| `src/domain/farm.ts`          | Pure rules: tend, treat, pick, mix, craft, give, buy, let time pass |
| `src/domain/save.ts`          | Runtime schema of the saved game                                    |
| `src/domain/keepsakes.ts`     | Achievement names of the first version                              |
| `src/domain/animal-styles.ts` | The animal styles a player can choose                               |
| `src/domain/language.ts`      | The languages, bilingual texts and number formats                   |
| `src/domain/animal-names.ts`  | German names of the animals                                         |
| `src/client/texts.ts`         | The words around the game: controls, notices, accessible names      |
| `src/client/language.ts`      | Shows a text in the language in use                                 |
| `src/client/game-model.ts`    | Model, messages, pure `update` and commands                         |
| `src/client/game-commands.ts` | Storage and the reset confirmation                                  |
| `src/client/feedback.ts`      | Turns the difference between two farms into short messages          |
| `src/client/panels.tsx`       | Story, Animals, Garden, Craft, Market and Book                      |
| `src/client/farm-view.tsx`    | Hosts the 3D scene, the gather button and the floating numbers      |
| `src/client/scene/`           | Three.js scene; `layout.ts` is pure and says what stands where      |

## Game loop

The page dispatches a tick every 100 ms, and `advance(farm, seconds)` lets that time pass.
Opening the game calls the same function with the time since the last save, so it does not
matter whether the page was open. Coats and crops stop when full, treats at five, the workbench when
it is empty and the shearing barn at its store limit. A clock set back changes nothing.

The game is saved every five seconds and when the page is hidden, under
`droch:fiber-empire:game` as `{ version: 2, savedAt, farm }`. A save of version 1 starts the
story from the beginning and keeps its achievements for the Book. An invalid save starts a
new game with a warning. With two open tabs the last save wins.

## Story

`story.ts` is a list of steps. A step has one task: read on, tend animals, deliver goods,
answer letters, befriend shy animals, search the farm, pick crops, mix
colours, make something once or wait. `farm.ts` counts towards the
current task and `begin` applies what a step brings: `arrive` for animals that move in, `shy`
for those that need treats first, `panel` for a finished tapestry panel. Recipes and market
offers name the step that unlocks them.

Dyes are stored with the fibers in `fibers`, so a recipe or letter can ask for either. Fields
added after the first preview of version 2 are optional in `save.ts` and start empty.

To add a chapter, give `home` a task and append the new steps after it: players who have
finished the story wait there, and steps inserted before it would be skipped for them. Move
the `end` task to the new last step, and add letters for what the chapter teaches.
Step IDs are stored in saves: do not rename or remove them.

The chosen animal style is stored on its own under `droch:fiber-empire:animal-style`, so
resetting the game keeps it. An unknown value means the first style.

## Languages

A text is a `Localized`: an object with English and German, so a missing translation is a
type error. The rules and the game model pass both along and never need to know the
language; `useText()` picks one while drawing. Changing the language therefore also changes
notices that are already on the screen.

`readLanguage` in `game-commands.ts` takes the choice under `droch:fiber-empire:language`,
or else German when `navigator.language` is any German locale and English for the rest. The
model holds the language in use, and the page's `lang` attribute follows it.

Animals are saved with their English name, which also identifies those of the story;
`animalName` translates it for display.

The settings dialog is shared by all apps. It is English unless an app passes `language`.

## Scene

`createFarm` receives a host element and returns functions to show a `FarmScene`
(animals with their coats, item counts, the garden, places to search), change night and style, and
`dispose()`. It reports taps on the yarn ball, animals, crops and places. It knows nothing about
the story or saves. It loads after the panels because Three.js is the largest part of the app. If WebGL is missing, the
view shows a message and the game continues through the button.

Buildings, crafts and trees are each merged into one mesh with vertex colors, so a copy
costs one draw call plus one per turning part. The farm has room for 12 sheep, 8 alpacas,
6 bunnies and 6 goats, all six tapestry panels, and three or four of everything else; a badge shows the total beyond that.

A farm that stays below 20 frames per second is drawn with fewer pixels (`sharpness.ts`), so
the panels stay responsive on devices without a usable graphics card, CI included.

Turning or unfolding a phone keeps the page and the player's camera angle; the distance
is scaled so the farm fills the new shape (`viewDistance`). Upright screens up to 1024 px
wide stack the farm above the panels, with two card columns when they fit; others place
them side by side.

Phones differ, up to `30rem` wide upright or `30rem` high sideways: the header is smaller and
each animal, plant or craft takes one compact row. On upright phones the tabs are at the
bottom edge and the panel takes three fifths of the space above them. The round button on
the farm folds the panel away so the farm fills the screen; any tab brings it back. The
query for upright phones is in both `index.tsx` and `style.css`.

iPhone Duo sizes are part of the browser test: about 466 points wide
folded, 669 × 951 open. These come from secondary sources, not from Apple.

The camera always orbits the yarn ball, which keeps the ball in the middle of the view.
The gather button sits in the middle of the farm, on top of the ball, at every size and
zoom. A press on the ball gathers too; any other drag turns the camera.

## Animals and their styles

The herd is the same in every style; a style only provides bodies and grass.

| File in `scene/`    | Responsibility                                                                |
| ------------------- | ----------------------------------------------------------------------------- |
| `herd.ts`           | Pure: what each animal does, where it walks, which tuft it eats, regrowth     |
| `styles/style.ts`   | The `AnimalStyle` and `Puppet` contracts, and one dynamic import per style    |
| `styles/gait.ts`    | Pure: where feet go, how legs and necks bend; not used by Natural             |
| `styles/crowd.ts`   | Draws all joints of all animals in one `BatchedMesh` (Paper and Storybook)    |
| `styles/paper/`     | Faceted parts in a joint hierarchy                                            |
| `styles/natural/`   | One skin per animal from a distance field, with wool in layers; own leg logic |
| `styles/knitted/`   | Yarn strands and stitches on a skeleton, with springs for soft parts          |
| `styles/storybook/` | Toon shading with ink outlines                                                |

- An animal reserves a tuft, turns, walks, lowers its head, eats, lifts its head and
  chews. Moves that press it into another animal are refused, idle neighbours are asked
  to make room, and touching animals part slowly. Pressing harder becomes possible the
  longer an animal has not eaten; without that some stayed wedged in a full herd.
- Every style has the same seven sheep, six alpacas, four bunnies and four goats
  in the same order. Goats use the sheep's frame with horns and a beard. Changing the
  style swaps the bodies through `herd.refit`: place, activity and character stay. An
  eating animal moves so its mouth remains at the tuft.
- The last choice wins while styles load. If one cannot be loaded, the current one stays
  and the farm says so.
- `build` gives the herd a body's measurements, such as `reach`: how far ahead of its
  middle the mouth touches the grass. `style.test.ts` checks it for every character.
- A foot on the ground keeps its place in the world until its turn to step.
- `groom(coat)` thins or fills a body's wool between shorn (0) and ready (1).
- `styles/rabbit.ts` has the joints and the hop that the bunnies of every style share.
- With reduced motion the herd is posed once, some animals eating, and never stepped.
- A full herd costs about 60 draw calls for the whole farm in Paper and Storybook, 140 in
  Knitted and 175 in Natural. Without `WEBGL_multi_draw` the first two need several
  hundred.

To add a style, add it to `animal-styles.ts` and implement `createStyle` in a folder of
its own. It must free everything it made in `dispose()`.

## Replacing a model

`sources` in `src/client/scene/models.ts` maps each model ID to a list of functions, one
per variant, that each return a Three.js object or a promise of one. Copies are dealt in
random order, and no variant repeats before all have appeared; a reload deals again.
Animals belong to a style instead: its `add()` returns a `Puppet` around any object, for
example a clone of a loaded file whose animations an `AnimationMixer` plays. To use a glTF file, put it in `public/models/`
and change that entry:

```ts
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

async function gltf(name: string) {
  const { scene } = await new GLTFLoader().loadAsync(`/fiber-empire/models/${name}.gltf`);
  scene.traverse((child) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });

  return scene;
}

// in `sources`
"fiber-farm": [() => gltf("barn")],
```

- Stand the model on `y = 0`, facing `+z`, about as large as the one it replaces.
  The barn is roughly 4 units high. The yarn ball is centred on its origin instead.
- Name a node `spin` to turn it around its own z axis.
- Export textures as separate files next to a `.gltf`. The site's
  Content-Security-Policy blocks textures packed into a `.glb`, because Three.js reads
  them through `blob:` URLs. Geometry and plain material colors in a `.glb` load fine.
- Copies are made with `clone()`. Models with a skeleton need `SkeletonUtils.clone`.
- Up to 12 sheep are visible at once, so mind the number of triangles.
