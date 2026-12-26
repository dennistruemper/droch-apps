import {
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Sphere,
  Sprite,
  SRGBColorSpace,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { AnimalStyleId } from "../../domain/index.ts";
import { createHerd, type Animal } from "./herd.ts";
import {
  animalIds,
  badgePlace,
  characters,
  dealer,
  fixedIds,
  herdLimits,
  meadowRadius,
  shown,
  slots,
  viewDistance,
  type Counts,
} from "./layout.ts";
import { loadModels } from "./models.ts";
import { loadStyle, type AnimalStyle, type Puppet } from "./styles/style.ts";

export type { Counts } from "./layout.ts";

export type Farm = {
  show(counts: Counts): void;
  /** Squashes the yarn ball and throws wool. */
  bounce(): void;
  setNight(night: boolean): void;
  /** Swaps the bodies; every animal keeps its place and character. Rejects when the
   * style cannot be loaded, and then the current one stays. */
  setStyle(style: AnimalStyleId): Promise<void>;
  dispose(): void;
};

type Member = {
  readonly character: number;
  /** Some walk a little faster than others. */
  readonly vigor: number;
  readonly animal: Animal;
  puppet: Puppet;
};

const tuftCount = 80;

const ballCenter = new Vector3(0, 2.6, 0);
const ballHit = new Sphere(ballCenter, 2.2);

const looks = {
  day: { sky: "#cfe8f3", grass: "#a8d08d", sun: "#fff1d6", sunPower: 2.6, ambient: 1.9 },
  night: { sky: "#2b2a4a", grass: "#7fa287", sun: "#b9c4ff", sunPower: 1.3, ambient: 1.1 },
};

/** Fast at first, slightly past full size, then settled. */
function popIn(progress: number) {
  const left = progress - 1;

  return 1 + 2.7 * left ** 3 + 1.7 * left ** 2;
}

function createBadge() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: texture, depthTest: false, fog: false }));
  sprite.scale.set(2.8, 1.4, 1);
  sprite.renderOrder = 1;
  sprite.visible = false;
  let current: number | null = null;

  return {
    sprite,
    set(count: number | null) {
      if (count === current) return;
      current = count;
      sprite.visible = count !== null;
      const context = canvas.getContext("2d");

      if (count === null || !context) return;
      context.clearRect(0, 0, 256, 128);
      context.fillStyle = "#fff8f0";
      context.beginPath();
      context.roundRect(28, 24, 200, 80, 40);
      context.fill();
      context.fillStyle = "#4a3728";
      context.font = "700 54px system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(`×${count}`, 128, 67);
      texture.needsUpdate = true;
    },
  };
}

/** Throws when the browser cannot provide WebGL. */
export async function createFarm(
  host: HTMLElement,
  options: {
    onGather: (at: { x: number; y: number }) => void;
    reducedMotion: MediaQueryList;
    style: AnimalStyleId;
  },
): Promise<Farm> {
  const renderer = new WebGLRenderer({ antialias: true });
  const herd = createHerd(tuftCount, Math.random);

  const [models, firstStyle] = await Promise.all([
    loadModels(),
    loadStyle(options.style, herd.tufts),
  ]);

  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.5, 160);
  const { domElement: canvas } = renderer;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  canvas.setAttribute("aria-hidden", "true");

  // Light and ground
  const background = new Color();
  const fog = new Fog(background, 60, 120);
  const ambient = new HemisphereLight("#ffffff", "#c9b79c", 1);
  const sun = new DirectionalLight("#ffffff", 1);
  sun.position.set(-14, 26, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -26;
  sun.shadow.camera.right = sun.shadow.camera.top = 26;
  sun.shadow.camera.far = 80;
  sun.shadow.normalBias = 0.06;
  scene.background = background;
  scene.fog = fog;

  const grass = new MeshStandardMaterial({ roughness: 1 });
  const earth = new MeshStandardMaterial({ color: "#b98d62", roughness: 1, flatShading: true });
  const path = new MeshStandardMaterial({ color: "#ecd9b4", roughness: 1 });

  const meadow = new Mesh(new CylinderGeometry(meadowRadius, meadowRadius, 0.6, 72), grass);
  meadow.position.y = -0.3;
  meadow.receiveShadow = true;
  const soil = new Mesh(new CylinderGeometry(meadowRadius - 0.3, 14, 7, 18), earth);
  soil.position.y = -4.1;
  const plaza = new Mesh(new CircleGeometry(3.4, 40), path);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  const stand = new Mesh(new CylinderGeometry(1.5, 1.8, 0.75, 20), earth);
  stand.position.y = 0.375;
  stand.receiveShadow = true;
  scene.add(ambient, sun, meadow, soil, plaza, stand);

  // Trees along the back edge and flowers across the meadow
  for (const [index, degrees] of [
    172, 184, 196, 209, 222, 236, 304, 318, 331, 344, 356,
  ].entries()) {
    const angle = (degrees * Math.PI) / 180;
    const radius = 20.6 + (index % 3) * 0.7;
    const tree = models("tree");
    tree.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    tree.rotation.y = index * 1.7;
    tree.scale.setScalar(0.95 + (index % 4) * 0.13);
    scene.add(tree);
  }

  const flowers = new InstancedMesh(
    new IcosahedronGeometry(0.11, 0),
    new MeshStandardMaterial({ roughness: 1 }),
    160,
  );

  const petals = ["#ffffff", "#f5b8d0", "#f7dc7f", "#c5b7ee"].map((value) => new Color(value));

  for (let index = 0; index < flowers.count; index++) {
    // The golden angle spreads the flowers evenly without a visible grid.
    const angle = index * 2.39996;
    const radius = 4.5 + (meadowRadius - 5.3) * Math.sqrt((index + 0.5) / flowers.count);
    flowers.setMatrixAt(
      index,
      new Matrix4().makeTranslation(Math.cos(angle) * radius, 0.1, Math.sin(angle) * radius),
    );
    flowers.setColorAt(index, petals[index % petals.length]!);
  }

  scene.add(flowers);

  // Animals and the grass they eat
  let style: AnimalStyle = firstStyle;
  let wornStyle = options.style;
  let wantedStyle = options.style;
  let disposed = false;
  scene.add(style.root);

  const yarn = models("yarn-ball");
  yarn.position.copy(ballCenter);
  scene.add(yarn);

  // Wool thrown by a click
  const wool = new InstancedMesh(
    new IcosahedronGeometry(0.2, 1),
    new MeshStandardMaterial({ color: "#fff6e6", roughness: 1 }),
    48,
  );

  wool.frustumCulled = false;

  const puffs = Array.from({ length: wool.count }, () => ({
    at: new Vector3(),
    velocity: new Vector3(),
    life: 0,
  }));

  let nextPuff = 0;
  scene.add(wool);

  // Owned things
  const fixed = fixedIds.map((id) => {
    const badge = createBadge();
    const place = badgePlace(id);
    badge.sprite.position.set(place.x, place.y, place.z);
    scene.add(badge.sprite);

    const objects: Object3D[] = [];

    return { id, badge, places: slots(id), objects };
  });

  const flocks = animalIds.map((id, index) => {
    const badge = createBadge();
    badge.sprite.position.set(index ? 5.5 : -5.5, 4.2, -5.5);
    scene.add(badge.sprite);

    const members: Member[] = [];

    const deal = dealer(
      Array.from({ length: characters[id] }, (_, character) => character),
      Math.random,
    );

    return { id, badge, members, deal };
  });

  const spinners = new Set<Object3D>();
  const arriving = new Map<Object3D, number>();
  let firstShow = true;

  /** Lets something new grow to its full size, but not what was there from the start. */
  function arrive(object: Object3D) {
    if (!firstShow && !options.reducedMotion.matches) {
      object.scale.setScalar(0.01);
      arriving.set(object, 0);
    }
  }

  function add(object: Object3D) {
    object.traverse((child) => {
      if (child.name === "spin") spinners.add(child);
    });
    scene.add(object);
    arrive(object);
  }

  function remove(object: Object3D) {
    object.traverse((child) => spinners.delete(child));
    arriving.delete(object);
    scene.remove(object);
  }

  function show(counts: Counts) {
    for (const item of fixed) {
      const { visible, badge } = shown(counts[item.id], item.places.length);

      while (item.objects.length > visible) remove(item.objects.pop()!);

      while (item.objects.length < visible) {
        const { x, z, rotation } = item.places[item.objects.length]!;
        const object = models(item.id);
        object.position.set(x, 0, z);
        object.rotation.y = rotation;
        item.objects.push(object);
        add(object);
      }

      item.badge.set(badge);
    }

    for (const flock of flocks) {
      const { visible, badge } = shown(counts[flock.id], herdLimits[flock.id]);

      while (flock.members.length > visible) {
        const { animal, puppet } = flock.members.pop()!;
        herd.remove(animal);
        arriving.delete(puppet.object);
        style.remove(puppet);
      }

      while (flock.members.length < visible) {
        const character = flock.deal();
        const vigor = 0.88 + Math.random() * 0.24;
        const puppet = style.add(flock.id, character);
        const animal = herd.add(measured(puppet, vigor));
        flock.members.push({ character, vigor, animal, puppet });
        follow(puppet, animal);
        puppet.hold(animal);
        arrive(puppet.object);
      }

      flock.badge.set(badge);
    }

    if (options.reducedMotion.matches) standStill();
    firstShow = false;
  }

  const measured = ({ build }: Puppet, vigor: number) => ({
    ...build,
    speed: build.speed * vigor,
  });

  function follow({ object }: Puppet, { x, z, heading }: Animal) {
    object.position.set(x, 0, z);
    object.rotation.y = heading;
  }

  /** Poses every animal without movement: some eat, some look around. */
  function standStill() {
    herd.settle();

    for (const { members } of flocks)
      for (const { puppet, animal } of members) {
        follow(puppet, animal);
        puppet.hold(animal);
      }
  }

  function moveAnimals(seconds: number) {
    herd.step(seconds);

    for (const { members } of flocks)
      for (const { puppet, animal } of members) {
        follow(puppet, animal);
        puppet.update(animal, seconds);
      }
  }

  async function setStyle(id: AnimalStyleId) {
    if (id === wantedStyle) return;
    wantedStyle = id;

    // Back to the style that is still on show while another one was loading.
    if (id === wornStyle) return;

    let next: AnimalStyle;

    try {
      next = await loadStyle(id, herd.tufts);
    } catch (error) {
      // A later choice decides what happens now.
      if (disposed || wantedStyle !== id) return;
      wantedStyle = wornStyle;
      throw error;
    }

    if (disposed || wantedStyle !== id || wornStyle === id) {
      next.dispose();

      return;
    }

    for (const { id: kind, members } of flocks)
      for (const member of members) {
        const puppet = next.add(kind, member.character);
        const progress = arriving.get(member.puppet.object);

        if (progress !== undefined) {
          arriving.delete(member.puppet.object);
          puppet.object.scale.copy(member.puppet.object.scale);
          arriving.set(puppet.object, progress);
        }

        member.puppet = puppet;
        herd.refit(member.animal, measured(puppet, member.vigor));
        follow(puppet, member.animal);
        puppet.hold(member.animal);
      }

    scene.remove(style.root);
    style.dispose();
    style = next;
    wornStyle = id;
    scene.add(style.root);
  }

  // Pointer: a press on the yarn ball gathers, anything else turns the camera.
  const raycaster = new Raycaster();

  function onPointer(event: PointerEvent) {
    if (event.button !== 0) return;
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    raycaster.setFromCamera(
      new Vector2((x / bounds.width) * 2 - 1, 1 - (y / bounds.height) * 2),
      camera,
    );

    if (event.type === "pointermove") {
      canvas.style.cursor = raycaster.ray.intersectsSphere(ballHit) ? "pointer" : "grab";

      return;
    }

    if (!raycaster.ray.intersectsSphere(ballHit)) return;
    // Registered before the camera controls, so they never see this press.
    event.stopImmediatePropagation();
    options.onGather({ x, y });
  }

  canvas.addEventListener("pointerdown", onPointer);
  canvas.addEventListener("pointermove", onPointer);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(ballCenter);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 9;
  controls.maxDistance = 62;
  controls.maxPolarAngle = 1.42;

  camera.position.set(0, 0.6, 0.8).add(ballCenter);
  let framedFrom = 1;

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;

    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // CSS stretches the canvas over fractions of a pixel.
    renderer.setSize(width, height, false);

    // Refit when a phone turns or unfolds, but keep the player's angle and zoom.
    const distance = viewDistance(camera.aspect);
    camera.position
      .sub(ballCenter)
      .multiplyScalar(distance / framedFrom)
      .add(ballCenter);
    framedFrom = distance;
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  let squash = 0;

  function bounce() {
    if (options.reducedMotion.matches) return;
    squash = 1;

    for (let index = 0; index < 5; index++) {
      const puff = puffs[nextPuff]!;
      nextPuff = (nextPuff + 1) % puffs.length;
      const angle = Math.random() * Math.PI * 2;
      puff.at.set(Math.cos(angle) * 1.6, 3.4, Math.sin(angle) * 1.6);
      puff.velocity.set(Math.cos(angle) * 3, 4 + Math.random() * 3, Math.sin(angle) * 3);
      puff.life = 1;
    }
  }

  // Someone who turns motion off sees the animals stand still, not frozen in a step.
  const onMotionChange = () => {
    if (options.reducedMotion.matches) standStill();
  };

  options.reducedMotion.addEventListener("change", onMotionChange);

  const matrix = new Matrix4();

  function animate(seconds: number) {
    for (const [object, progress] of arriving) {
      const next = Math.min(1, progress + seconds * 2.2);
      object.scale.setScalar(Math.max(0.01, popIn(next)));

      if (next === 1) arriving.delete(object);
      else arriving.set(object, next);
    }

    squash = Math.max(0, squash - seconds * 4);
    const press = Math.sin(squash * Math.PI) * 0.13;
    yarn.scale.set(1 + press, 1 - press, 1 + press);

    for (const [index, puff] of puffs.entries()) {
      puff.life = Math.max(0, puff.life - seconds * 1.1);
      puff.velocity.y -= seconds * 11;
      puff.at.addScaledVector(puff.velocity, seconds);
      matrix.makeScale(puff.life, puff.life, puff.life).setPosition(puff.at);
      wool.setMatrixAt(index, matrix);
    }

    wool.instanceMatrix.needsUpdate = true;

    const moving = !options.reducedMotion.matches;

    if (moving) {
      for (const spinner of spinners) spinner.rotation.z -= seconds * 1.2;
      moveAnimals(seconds);
    }

    style.update(moving ? seconds : 0, camera.position);
  }

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    // A hidden tab pauses the loop; continue without a jump.
    animate(Math.min(0.1, Math.max(0, now - last) / 1000));
    last = now;
    controls.update();
    renderer.render(scene, camera);
  });

  host.prepend(canvas);

  return {
    show,
    bounce,
    setNight(night) {
      const look = night ? looks.night : looks.day;
      background.set(look.sky);
      fog.color.set(look.sky);
      grass.color.set(look.grass);
      sun.color.set(look.sun);
      sun.intensity = look.sunPower;
      ambient.intensity = look.ambient;
    },
    setStyle,
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      options.reducedMotion.removeEventListener("change", onMotionChange);
      scene.remove(style.root);
      style.dispose();
      controls.dispose();
      scene.traverse((object) => {
        if (!(object instanceof Mesh || object instanceof Sprite)) return;
        const material: Material | Material[] = object.material;
        object.geometry.dispose();

        for (const item of [material].flat()) item.dispose();

        if (object instanceof Sprite) object.material.map?.dispose();
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}
