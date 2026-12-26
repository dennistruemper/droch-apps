# Fiber Empire architecture

| Part                          | Responsibility                                                 |
| ----------------------------- | -------------------------------------------------------------- |
| `src/domain/catalog.ts`       | Producers, projects, upgrades and achievements                 |
| `src/domain/game.ts`          | Pure rules: gather, advance time, buy, unlock                  |
| `src/domain/save.ts`          | Runtime schema of the saved game                               |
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

## Scene

`createFarm` receives a host element and returns `show(counts)`, `bounce()`,
`setNight()` and `dispose()`. It knows nothing about prices or saves. It loads after
the shop because Three.js is the largest part of the app. If WebGL is missing, the
view shows a message and the game continues through the button.

Each code-built model is merged into one mesh with vertex colors, so a copy costs one
draw call plus one per turning part. The farm shows at most 24 sheep, 16 alpacas and
three or four of everything else; a badge shows the total beyond that.

Turning or unfolding a phone keeps the page and the player's camera angle; the distance
is scaled so the farm fills the new shape (`viewDistance`). Upright screens up to 1024 px
wide stack the farm above the shop, with two card columns when they fit; others place
them side by side. iPhone Duo sizes are part of the browser test: about 466 points wide
folded, 669 × 951 open. These come from secondary sources, not from Apple.

The camera always orbits the yarn ball, which keeps the ball in the middle of the view.
A press on the ball gathers; any other drag turns the camera.

## Replacing a model

`sources` in `src/client/scene/models.ts` maps each model ID to a list of functions, one
per variant, that each return a Three.js object or a promise of one. Sheep have seven
variants and alpacas six. Copies are dealt in random order, and no variant repeats before
all have appeared; a reload deals again. To use a glTF file, put it in `public/models/`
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
sheep: [() => gltf("sheep"), () => gltf("ram")],
```

- Stand the model on `y = 0`, facing `+z`, about as large as the one it replaces.
  A sheep is roughly 1.5 units high. The yarn ball is centred on its origin instead.
- Name a node `spin` to turn it around its own z axis, like the mill's sails.
- Export textures as separate files next to a `.gltf`. The site's
  Content-Security-Policy blocks textures packed into a `.glb`, because Three.js reads
  them through `blob:` URLs. Geometry and plain material colors in a `.glb` load fine.
- Copies are made with `clone()`. Models with a skeleton need `SkeletonUtils.clone`,
  and their animations need an `AnimationMixer`; neither exists yet.
- Up to 24 copies are visible at once, so keep animals to a few thousand triangles.
