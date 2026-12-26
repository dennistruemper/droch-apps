# Fiber Empire architecture

| Part                          | Responsibility                                                 |
| ----------------------------- | -------------------------------------------------------------- |
| `src/domain/catalog.ts`       | Producers, projects, upgrades and achievements                 |
| `src/domain/game.ts`          | Pure rules: gather, advance time, buy, unlock                  |
| `src/domain/save.ts`          | Runtime schema of the saved game                               |
| `src/domain/animal-styles.ts` | The animal styles a player can choose                          |
| `src/client/game-model.ts`    | Model, messages, pure `update` and commands                    |
| `src/client/game-commands.ts` | Storage and the reset confirmation                             |
| `src/client/shop.tsx`         | Producers, Projects, Upgrades and Progress                     |
| `src/client/farm-view.tsx`    | Hosts the 3D scene, the gather button and the floating numbers |
| `src/client/scene/`           | Three.js scene; `layout.ts` is pure and says what stands where |

## Game loop

The page dispatches a tick every 100 ms. Production follows the elapsed time, so a
throttled background tab catches up. The game is saved every five seconds and when
the page is hidden, under `droch:fiber-empire:game` as `{ version: 1, game }`. An
invalid save starts a new game with a warning. With two open tabs the last save wins.

The chosen animal style is stored on its own under `droch:fiber-empire:animal-style`, so
resetting the game keeps it. An unknown value means the first style.

## Scene

`createFarm` receives a host element and returns `show(counts)`, `bounce()`,
`setNight()`, `setStyle()` and `dispose()`. It knows nothing about prices or saves. It loads after
the shop because Three.js is the largest part of the app. If WebGL is missing, the
view shows a message and the game continues through the button.

Buildings, crafts and trees are each merged into one mesh with vertex colors, so a copy
costs one draw call plus one per turning part. The farm shows at most 24 sheep, 16 alpacas and
three or four of everything else; a badge shows the total beyond that.

Turning or unfolding a phone keeps the page and the player's camera angle; the distance
is scaled so the farm fills the new shape (`viewDistance`). Upright screens up to 1024 px
wide stack the farm above the shop, with two card columns when they fit; others place
them side by side. iPhone Duo sizes are part of the browser test: about 466 points wide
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
- Every style has the same seven sheep and six alpacas in the same order. Changing the
  style swaps the bodies through `herd.refit`: place, activity and character stay. An
  eating animal moves so its mouth remains at the tuft.
- The last choice wins while styles load. If one cannot be loaded, the current one stays
  and the farm says so.
- `build` gives the herd a body's measurements, such as `reach`: how far ahead of its
  middle the mouth touches the grass. `style.test.ts` checks it for every character.
- A foot on the ground keeps its place in the world until its turn to step.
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
"fiber-mill": [() => gltf("mill")],
```

- Stand the model on `y = 0`, facing `+z`, about as large as the one it replaces.
  The barn is roughly 4 units high. The yarn ball is centred on its origin instead.
- Name a node `spin` to turn it around its own z axis, like the mill's sails.
- Export textures as separate files next to a `.gltf`. The site's
  Content-Security-Policy blocks textures packed into a `.glb`, because Three.js reads
  them through `blob:` URLs. Geometry and plain material colors in a `.glb` load fine.
- Copies are made with `clone()`. Models with a skeleton need `SkeletonUtils.clone`.
- Up to 24 sheep are visible at once. The current styles draw about 0.8 to 1.1 million
  triangles for a full farm in the first view.
