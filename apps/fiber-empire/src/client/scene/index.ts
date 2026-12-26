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
import type { AnimalStyleId, CropId } from "../../domain/index.ts";
import { createHerd, type Animal } from "./herd.ts";
import {
  badgePlace,
  characters,
  fixedIds,
  gardenPlaces,
  meadowRadius,
  shown,
  slots,
  spotPlaces,
  viewDistance,
  type AnimalId,
  type Counts,
} from "./layout.ts";
import { loadModels, panelIds } from "./models.ts";
import { createSharpness } from "./sharpness.ts";
import { loadStyle, type AnimalStyle, type Puppet } from "./styles/style.ts";

/** Everything of the game that can be seen on the farm. */
export type FarmScene = {
  readonly animals: readonly {
    readonly id: number;
    readonly kind: AnimalId;
    readonly character: number;
    /** 0 is freshly shorn, 1 a full coat. */
    readonly coat: number;
    /** Shows a sign above the animal: its wool can be taken. */
    readonly ready: boolean;
  }[];
  readonly counts: Counts;
  /** What grows in the garden; 1 can be picked. */
  readonly garden: readonly { readonly id: CropId; readonly grown: number }[];
  /** Places to look at, by ID. */
  readonly spots: readonly string[];
};

type Place = { x: number; y: number };

export type Farm = {
  show(scene: FarmScene): void;
  /** Squashes the yarn ball and throws wool. */
  bounce(): void;
  setNight(night: boolean): void;
  /** Swaps the bodies; every animal keeps its place and character. Rejects when the
   * style cannot be loaded, and then the current one stays. */
  setStyle(style: AnimalStyleId): Promise<void>;
  dispose(): void;
};

type Member = {
  readonly id: number;
  readonly kind: AnimalId;
  readonly sign: Sprite;
  readonly character: number;
  /** Some walk a little faster than others. */
  readonly vigor: number;
  readonly animal: Animal;
  puppet: Puppet;
  coat: number;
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

/** A round sign that floats above something the player can tap. */
function signMaterial(draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");

  if (context) {
    context.fillStyle = "#fff8f0";
    context.strokeStyle = "#4a3728";
    context.lineWidth = 6;
    context.beginPath();
    context.arc(64, 64, 56, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    draw(context);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;

  return new SpriteMaterial({ map: texture, depthTest: false, fog: false });
}

/** A puff of wool. */
function drawWool(context: CanvasRenderingContext2D) {
  context.fillStyle = "#e07b39";

  for (const [x, y, radius] of [
    [44, 70, 17],
    [64, 54, 20],
    [85, 68, 17],
    [64, 77, 18],
  ] as const) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
}

/** A paw print. */
function drawPaw(context: CanvasRenderingContext2D) {
  context.fillStyle = "#4a3728";

  for (const [x, y, width, height] of [
    [64, 80, 21, 17],
    [37, 56, 9, 12],
    [54, 41, 9, 13],
    [75, 41, 9, 13],
    [92, 56, 9, 12],
  ] as const) {
    context.beginPath();
    context.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
    context.fill();
  }
}

/** Two leaves. */
function drawLeaf(context: CanvasRenderingContext2D) {
  context.fillStyle = "#5c9a48";

  for (const [x, turn] of [
    [48, -0.6],
    [80, 0.6],
  ] as const) {
    context.beginPath();
    context.ellipse(x, 58, 14, 28, turn, 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = "#4a3728";
  context.fillRect(61, 72, 6, 26);
}

/** Middle of the body and height of the sign above it. */
const heights: Record<AnimalId, { body: number; sign: number }> = {
  sheep: { body: 0.9, sign: 2.35 },
  alpaca: { body: 1.2, sign: 3.3 },
  angora: { body: 0.45, sign: 1.75 },
  goat: { body: 0.9, sign: 2.55 },
};

/** Throws when the browser cannot provide WebGL. */
export async function createFarm(
  host: HTMLElement,
  options: {
    onGather: (at: Place) => void;
    onAnimal: (id: number, at: Place) => void;
    onCrop: (id: CropId, at: Place) => void;
    onSpot: (id: string) => void;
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

  const members = new Map<number, Member>();
  const woolSign = signMaterial(drawWool);
  const pawSign = signMaterial(drawPaw);
  const leafSign = signMaterial(drawLeaf);
  const spots = new Map<string, Sprite>();
  const plants = new Map<CropId, { object: Object3D; sign: Sprite }>();

  function sign(material: SpriteMaterial) {
    const sprite = new Sprite(material);
    sprite.scale.setScalar(1.25);
    sprite.renderOrder = 1;
    scene.add(sprite);

    return sprite;
  }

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

  function leave(member: Member) {
    herd.remove(member.animal);
    arriving.delete(member.puppet.object);
    scene.remove(member.sign);
    style.remove(member.puppet);
    members.delete(member.id);
  }

  function show({ animals, counts, garden, spots: searched }: FarmScene) {
    for (const item of fixed) {
      const { visible, badge } = shown(counts[item.id], item.places.length);

      while (item.objects.length > visible) remove(item.objects.pop()!);

      while (item.objects.length < visible) {
        const { x, z, rotation } = item.places[item.objects.length]!;

        const object = models(
          item.id === "tapestry" ? (panelIds[item.objects.length] ?? item.id) : item.id,
        );

        object.position.set(x, 0, z);
        object.rotation.y = rotation;
        item.objects.push(object);
        add(object);
      }

      item.badge.set(badge);
    }

    for (const member of members.values())
      if (!animals.some(({ id }) => id === member.id)) leave(member);

    for (const { id, kind, character, coat, ready } of animals) {
      const known = members.get(id);

      if (known) {
        known.puppet.groom(coat);
        known.sign.visible = ready;
        known.coat = coat;
        continue;
      }

      const vigor = 0.88 + Math.random() * 0.24;
      const body = character % characters[kind];
      const puppet = style.add(kind, body);
      const animal = herd.add(measured(puppet, vigor));

      const member: Member = {
        id,
        kind,
        character: body,
        vigor,
        animal,
        puppet,
        coat,
        sign: sign(woolSign),
      };

      members.set(id, member);
      member.sign.visible = ready;
      puppet.groom(coat);
      follow(member);
      puppet.hold(animal);
      arrive(puppet.object);
    }

    for (const [id, { object, sign: above }] of plants)
      if (!garden.some((crop) => crop.id === id)) {
        remove(object);
        scene.remove(above);
        plants.delete(id);
      }

    for (const { id, grown } of garden) {
      const { x, z, sign: height } = gardenPlaces[id];
      let plant = plants.get(id);

      if (!plant) {
        const object = models(id);
        object.position.set(x, 0, z);
        add(object);
        plant = { object, sign: sign(leafSign) };
        plant.sign.position.set(x, height, z);
        plants.set(id, plant);
      }

      plant.sign.visible = grown === 1;
      plant.object.getObjectByName("grows")?.scale.setScalar(0.25 + 0.75 * grown);
    }

    for (const [id, sprite] of spots)
      if (!searched.includes(id)) {
        scene.remove(sprite);
        spots.delete(id);
      }

    for (const id of searched) {
      const place = spotPlaces[id];

      if (!place || spots.has(id)) continue;
      const sprite = sign(pawSign);
      sprite.position.set(place.x, place.y ?? 1.6, place.z);
      sprite.scale.setScalar(1.9);
      spots.set(id, sprite);
    }

    if (options.reducedMotion.matches) standStill();
    firstShow = false;
  }

  const measured = ({ build }: Puppet, vigor: number) => ({
    ...build,
    speed: build.speed * vigor,
  });

  function follow({ kind, sign: above, puppet: { object }, animal: { x, z, heading } }: Member) {
    object.position.set(x, 0, z);
    object.rotation.y = heading;
    above.position.set(x, heights[kind].sign, z);
  }

  /** Poses every animal without movement: some eat, some look around. */
  function standStill() {
    herd.settle();

    for (const member of members.values()) {
      follow(member);
      member.puppet.hold(member.animal);
    }
  }

  function moveAnimals(seconds: number) {
    herd.step(seconds);

    for (const member of members.values()) {
      follow(member);
      member.puppet.update(member.animal, seconds);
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

    for (const member of members.values()) {
      const puppet = next.add(member.kind, member.character);
      const progress = arriving.get(member.puppet.object);

      if (progress !== undefined) {
        arriving.delete(member.puppet.object);
        puppet.object.scale.copy(member.puppet.object.scale);
        arriving.set(puppet.object, progress);
      }

      member.puppet = puppet;
      puppet.groom(member.coat);
      herd.refit(member.animal, measured(puppet, member.vigor));
      follow(member);
      puppet.hold(member.animal);
    }

    scene.remove(style.root);
    style.dispose();
    style = next;
    wornStyle = id;
    scene.add(style.root);
  }

  // Pointer: a press on the yarn ball gathers, a tap on an animal or a sign uses it, and
  // anything else turns the camera.
  const raycaster = new Raycaster();
  const target = new Sphere();
  const touched = new Vector3();
  let pressed: { x: number; y: number; at: number } | null = null;

  /** The nearest thing below the pointer, with a little room around it for fingers. */
  function pick():
    | { kind: "animal"; id: number }
    | { kind: "crop"; id: CropId }
    | { kind: "spot"; id: string }
    | null {
    let nearest = Infinity;
    let found: ReturnType<typeof pick> = null;

    const probe = (x: number, y: number, z: number, radius: number, hit: typeof found) => {
      target.center.set(x, y, z);
      target.radius = radius;

      if (!raycaster.ray.intersectSphere(target, touched)) return;
      const distance = touched.distanceTo(camera.position);

      if (distance >= nearest) return;
      nearest = distance;
      found = hit;
    };

    for (const { id, kind, animal, sign: above } of members.values()) {
      const { body } = heights[kind];
      probe(animal.x, body, animal.z, kind === "angora" ? 0.75 : 1, { kind: "animal", id });

      if (above.visible) {
        const { x, y, z } = above.position;
        probe(x, y, z, 0.75, { kind: "animal", id });
      }
    }

    for (const [id, { object, sign: above }] of plants) {
      const { x, z } = object.position;
      probe(x, 0.6, z, 1.3, { kind: "crop", id });

      if (above.visible) probe(x, above.position.y, z, 0.9, { kind: "crop", id });
    }

    for (const [id, { position }] of spots)
      probe(position.x, position.y, position.z, 1.3, { kind: "spot", id });

    return found;
  }

  function aim(event: PointerEvent) {
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    raycaster.setFromCamera(
      new Vector2((x / bounds.width) * 2 - 1, 1 - (y / bounds.height) * 2),
      camera,
    );

    return { x, y };
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const at = aim(event);
    pressed = null;

    if (pick() || !raycaster.ray.intersectsSphere(ballHit)) {
      pressed = { ...at, at: event.timeStamp };

      return;
    }

    // Registered before the camera controls, so they never see this press.
    event.stopImmediatePropagation();
    options.onGather(at);
  }

  function onPointerUp(event: PointerEvent) {
    const start = pressed;
    pressed = null;

    if (!start || event.timeStamp - start.at > 600) return;
    const at = aim(event);

    if (Math.hypot(at.x - start.x, at.y - start.y) > 10) return;
    const hit = pick();

    if (hit?.kind === "animal") options.onAnimal(hit.id, at);
    else if (hit?.kind === "crop") options.onCrop(hit.id, at);
    else if (hit) options.onSpot(hit.id);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== "mouse" || event.buttons) return;
    aim(event);
    canvas.style.cursor = raycaster.ray.intersectsSphere(ballHit) || pick() ? "pointer" : "grab";
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointermove", onPointerMove);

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
    // Resizing clears the picture after this frame was drawn, which would flash.
    renderer.render(scene, camera);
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
  const sharpness = createSharpness(renderer.getPixelRatio());
  renderer.setAnimationLoop((now) => {
    const ratio = sharpness(now - last);

    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);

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

      for (const material of [woolSign, pawSign, leafSign]) {
        material.map?.dispose();
        material.dispose();
      }

      renderer.dispose();
      canvas.remove();
    },
  };
}
