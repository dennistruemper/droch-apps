import {
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshToonMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { buildRabbit, type Blob, type Palette } from "../rabbit.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const ink = 0x613e39,
  cream = 0xffeed0,
  white = 0xfffcf6,
  peach = 0xffddc5,
  cocoa = 0x815451;

type Look = {
  coat: number;
  face: number;
  hair: number;
  size?: number;
  ram?: boolean;
  scarf?: number;
  blanket?: boolean;
  alpaca?: boolean;
  shaggy?: boolean;
  goat?: boolean;
};

export const flock: Look[] = [
  { coat: 0xf1fbff, face: peach, hair: cream },
  { coat: white, face: 0x57454b, hair: 0x57454b },
  { coat: 0xf4d699, face: peach, hair: cream, ram: true, size: 1.1 },
  { coat: 0xb58264, face: cocoa, hair: 0x905e4c },
  { coat: white, face: peach, hair: white, size: 0.65 },
  { coat: cream, face: 0x503b40, hair: cream },
  { coat: 0xd9d4e4, face: peach, hair: 0xb8aabd, scarf: 0xe75657, shaggy: true },
];

export const herd: Look[] = [
  { coat: 0xe8b583, face: cream, hair: cream, scarf: 0xf88da9 },
  { coat: white, face: peach, hair: white, shaggy: true },
  { coat: cocoa, face: 0xdba687, hair: 0x75463b },
  { coat: 0xb57b57, face: white, hair: 0xba7954, blanket: true },
  { coat: 0xafa8b7, face: white, hair: 0xdad7e3, scarf: 0xffbd42 },
  { coat: 0xf6daab, face: white, hair: white, size: 0.62 },
].map((look) => ({ ...look, alpaca: true }));

export const trip: Look[] = [
  { coat: white, face: 0xfff1e2, hair: white },
  { coat: 0xc9c4d4, face: 0xb8aabd, hair: 0xe6e2ee },
  { coat: 0x9a6a50, face: cocoa, hair: cream, size: 1.05 },
  { coat: 0xf4d699, face: peach, hair: 0xe8b583, size: 0.68 },
].map((look) => ({ ...look, goat: true }));

type XYZ = [number, number, number];

export const toon = new MeshToonMaterial({ vertexColors: true });

// Bake a reversed, expanded ink shell into the same draw as each articulated part.
function paint(shape: BufferGeometry, color: number, width = 0.017) {
  const geo = shape.index ? shape.toNonIndexed() : shape;
  geo.deleteAttribute("uv");

  const p = geo.getAttribute("position"),
    n = geo.getAttribute("normal");

  const tint = new Color(color).multiplyScalar(0.87),
    edge = new Color(ink);

  const colors = new Float32Array(p.count * 3);

  for (let i = 0; i < p.count; i++) tint.toArray(colors, 3 * i);
  geo.setAttribute("color", new Float32BufferAttribute(colors, 3));

  if (!width) return geo;
  const shell = geo.clone();

  for (let i = 0; i < p.count; i++) {
    // Swap the first two vertices of each triangle.
    const k = i % 3 === 2 ? i : i % 3 === 1 ? i - 1 : i + 1;
    shell
      .getAttribute("position")
      .setXYZ(
        i,
        p.getX(k) + width * n.getX(k),
        p.getY(k) + width * n.getY(k),
        p.getZ(k) + width * n.getZ(k),
      );
    shell.getAttribute("color").setXYZ(i, edge.r, edge.g, edge.b);
  }

  return mergeGeometries([geo, shell]);
}

function oval(c: number, at: XYZ, r: XYZ, turn = 0, line = 0.017, detail = 9) {
  return paint(
    new SphereGeometry(1, detail, Math.ceil(detail * 0.65))
      .scale(...r)
      .rotateZ(turn)
      .translate(...at),
    c,
    line,
  );
}

function stroke(c: number, r: number, ...points: XYZ[]) {
  return paint(
    new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 10, r, 5),
    c,
    0,
  );
}

function joint(parent: Object3D, name: string, parts: BufferGeometry[], at: XYZ = [0, 0, 0]) {
  const mesh = new Mesh(mergeGeometries(parts), toon);
  mesh.name = name;
  mesh.position.set(...at);
  mesh.castShadow = name === "body" || name === "head" || name === "neck" || name.startsWith("leg");
  parent.add(mesh);

  return mesh;
}

export function illustrated(look: Look) {
  const { coat, face, hair, alpaca, scarf, blanket, size = 1 } = look;

  const root = new Group(),
    rig = new Group();

  root.add(rig);
  rig.name = "rig";
  rig.scale.setScalar(size);

  const y = alpaca ? 1.06 : 0.83,
    w = alpaca ? 0.47 : look.goat ? 0.5 : 0.58;

  const body = [oval(coat, [0, 0, 0], [w, 0.51, 0.78], 0, 0.021, 15)];

  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;

    for (const h of [-0.14, 0.16]) {
      const r = look.shaggy ? 0.316 : 0.272;
      body.push(
        oval(
          coat,
          [Math.sin(a) * (w - 0.21), h, Math.cos(a) * 0.56],
          [r, r + 0.035, r],
          0,
          0.014,
          8,
        ),
      );
    }
  }

  for (const z of [-0.36, 0, 0.36]) body.push(oval(coat, [0, 0.28, z], [w * 0.8, 0.275, 0.37]));

  if (blanket) {
    for (const side of [-1, 1]) {
      for (const [i, c] of [0xe25b53, 0xffcb55, 0x459a99, 0xffcb55, 0xe25b53].entries()) {
        body.push(oval(c, [side * 0.55, 0.08, (i - 2) * 0.14], [0.085, 0.41, 0.105], 0, 0.009));
      }
    }

    body.push(oval(0xe25b53, [0, 0.41, 0], [0.57, 0.19, 0.39]));
  }

  joint(rig, "body", body, [0, y, 0]);
  joint(rig, "tail", [oval(coat, [0, 0.035, -0.13], [0.165, 0.17, 0.23])], [0, y + 0.11, -0.72]);

  for (const side of [-1, 1]) {
    for (const front of [-1, 1]) {
      const length = alpaca ? 0.89 : 0.62;
      joint(
        rig,
        `leg${side},${front}`,
        [
          oval(alpaca ? coat : face, [0, length * 0.56, 0], [0.119, length * 0.56, 0.127]),
          oval(ink, [0, 0.092, 0.019], [0.128, 0.098, 0.144], 0, 0),
        ],
        [side * 0.265, 0, front * 0.4],
      );
    }
  }

  const neckColor = blanket ? cream : coat;
  const neck = [oval(neckColor, [0, 0.48, 0], [0.299, 0.65, 0.3], 0, 0.018, 12)];

  if (scarf) {
    neck.push(
      paint(
        new TorusGeometry(0.302, 0.083, 7, 16).rotateX(Math.PI / 2).translate(0, 0.52, 0),
        scarf,
      ),
    );
    neck.push(oval(scarf, [0.21, 0.32, 0.256], [0.096, 0.239, 0.062], 0.27));
  }

  joint(rig, "neck", neck, [0, y, 0.49]);
  const headParts = [oval(face, [0, 0, 0], [0.411, 0.365, 0.36], 0, 0.021, 18)];

  const eyes = [],
    happy = [],
    jaw = [oval(alpaca ? peach : cream, [0, -0.116, 0.316], [0.176, 0.126, 0.096], 0, 0, 14)];

  for (const s of [-1, 1]) {
    eyes.push(
      oval(0x482d2b, [s * 0.18, 0.024, 0.319], [0.067, 0.084, 0.043], 0, 0, 12),
      oval(white, [s * 0.18 - 0.016, 0.055, 0.359], [0.022, 0.023, 0.012], 0, 0),
      oval(white, [s * 0.18 + 0.019, 0.006, 0.362], [0.01, 0.01, 0.007], 0, 0),
    );
    happy.push(
      stroke(
        ink,
        0.017,
        [s * 0.115, 0.003, 0.352],
        [s * 0.177, 0.057, 0.335],
        [s * 0.245, 0.003, 0.295],
      ),
    );
    headParts.push(oval(0xff9391, [s * 0.24, -0.083, 0.277], [0.079, 0.042, 0.034], 0, 0, 12));
    jaw.push(
      stroke(
        ink,
        0.012,
        [0, -0.109, 0.415],
        [s * 0.028, -0.149, 0.414],
        [s * 0.078, -0.151, 0.402],
        [s * 0.102, -0.123, 0.395],
      ),
    );
  }

  if (look.goat)
    jaw.push(
      oval(hair, [0, -0.29, 0.33], [0.075, 0.13, 0.06], 0, 0.012),
      oval(hair, [0, -0.38, 0.34], [0.045, 0.1, 0.04], 0, 0.012),
    );

  jaw.push(oval(ink, [0, -0.082, 0.409], [0.046, 0.029, 0.019], 0, 0));
  const head = joint(rig, "head", headParts);
  head.scale.setScalar(size < 0.8 ? 1.17 : 1);
  joint(head, "eyes", eyes);
  joint(head, "happy", happy);
  joint(head, "jaw", jaw);

  // A goat only has a tuft between its horns.
  const curls = look.goat
    ? [oval(hair, [0, 0.35, 0.12], [0.15, 0.13, 0.15], 0, 0.014, 11)]
    : [oval(hair, [0, 0.326, 0.015], [0.405, 0.193, 0.346], 0, 0.016, 12)];

  for (let i = look.goat ? 3 : -2; i <= 2; i++) {
    const x = i * 0.16,
      h = 0.32 - Math.abs(i) * 0.047,
      z = 0.249 - i * i * 0.032;

    curls.push(oval(hair, [x, h, z], [0.162, 0.156, 0.159], 0, 0.014, 11));

    if (Math.abs(i) === 1)
      curls.push(
        stroke(
          ink,
          0.011,
          [x - 0.09, h - 0.046, z + 0.127],
          [x - 0.048, h - 0.094, z + 0.124],
          [x + 0.038, h - 0.08, z + 0.14],
          [x + 0.058, h - 0.023, z + 0.151],
          [x + 0.013, h + 0.01, z + 0.162],
          [x - 0.012, h - 0.024, z + 0.161],
        ),
      );
  }

  joint(head, "curls", curls);

  for (const s of [-1, 1]) {
    const r: XYZ = alpaca ? [0.114, 0.286, 0.081] : [0.222, 0.106, 0.086];

    const ear = joint(
      head,
      "ear" + s,
      [
        oval(face, [0, 0, 0], r),
        oval(alpaca ? 0xf69993 : 0x98d6c6, [0, 0, 0.057], [r[0] * 0.74, r[1] * 0.65, 0.034], 0, 0),
      ],
      alpaca ? [s * 0.292, 0.402, -0.06] : [s * 0.459, 0.068, -0.04],
    );

    ear.rotation.z = -s * 0.39;

    if (look.goat)
      joint(
        head,
        "horn",
        [0, 1, 2, 3, 4].map((index) =>
          oval(
            index % 2 ? 0xc98a49 : 0xdba566,
            [s * (0.17 + index * 0.035), 0.33 + index * 0.1, 0.02 - index * index * 0.022],
            [0.088 - index * 0.013, 0.085, 0.088 - index * 0.013],
            0,
            0.012,
          ),
        ),
      );

    if (look.ram)
      joint(head, "horn", [
        paint(
          new TorusGeometry(0.206, 0.087, 8, 18, 5.25)
            .rotateZ(0.69)
            .rotateY(s * 1.14)
            .translate(s * 0.44, 0.114, 0.055),
          0xc98a49,
        ),
      ]);
  }

  return root;
}

const pink = { inner: 0xf69993, eye: 0x482d2b, nose: 0xee8a86, glint: white };

const warren: readonly Palette<number>[] = [
  { ...pink, coat: white, face: 0xfff1e2 },
  { ...pink, coat: 0xd9d4e4, face: 0xb8aabd },
  { ...pink, coat: 0xf4d699, face: 0xe8b583 },
  { ...pink, coat: 0xb58264, face: cocoa, size: 0.85 },
];

function draw(blobs: Blob<number>[]) {
  const shapes = blobs.flatMap(({ kind, tint, at: [x, y, z], size: [w, h, d] }) => {
    if (kind === "bead") return [oval(tint, [x, y, z], [w, h, d], 0, 0)];

    if (kind === "skin" || w < 0.3)
      return [oval(tint, [x, y, z], [w, h, d], 0, tint === pink.inner ? 0 : 0.014, 11)];

    // The big coat is a cloud of overlapping puffs.
    return [
      oval(tint, [x, y, z], [w, h, d], 0, 0.016, 13),
      ...Array.from({ length: 9 }, (_, index) => {
        const angle = (index / 9) * Math.PI * 2;

        return oval(
          tint,
          [
            x + Math.sin(angle) * w * 0.72,
            y + (index % 2 ? 0.12 : -0.08),
            z + Math.cos(angle) * d * 0.72,
          ],
          [w * 0.46, h * 0.5, d * 0.42],
          0,
          0.013,
          8,
        );
      }),
    ];
  });

  const mesh = new Mesh(mergeGeometries(shapes), toon);
  mesh.castShadow = true;

  return mesh;
}

export const rabbits = warren.map((look) => () => buildRabbit(look, draw));
