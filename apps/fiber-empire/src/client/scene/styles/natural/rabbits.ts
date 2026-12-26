import {
  Color,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedBufferGeometry,
  Mesh,
  MeshStandardMaterial,
  type BufferGeometry,
  type Material,
} from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { buildRabbit, type Blob, type Palette } from "../rabbit.ts";

const base = { inner: "#e3a598", eye: "#2a1c18", nose: "#d98f86", glint: "#ffffff" };

const looks: readonly Palette<string>[] = [
  { ...base, coat: "#fdf9f0", face: "#f3e8d8" },
  { ...base, coat: "#b9b3b0", face: "#8d8683" },
  { ...base, coat: "#e3c08d", face: "#cf9d63" },
  { ...base, coat: "#8a6047", face: "#6b4837", size: 0.85 },
];

export const rabbitLayers = 14;

const skin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const wet = new MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });

/** `under` darkens the skin that shows between the hairs. */
function shape({ tint, at, size }: Blob<string>, detail: number, under = 1) {
  const sphere = new IcosahedronGeometry(1, detail);
  sphere.deleteAttribute("uv");
  sphere.deleteAttribute("normal");

  const geometry = mergeVertices(sphere)
    .scale(...size)
    .translate(...at);

  geometry.computeVertexNormals();
  const { r, g, b } = new Color(tint);
  const count = geometry.getAttribute("position").count;
  const colors = Array.from({ length: count }, () => [r * under, g * under, b * under]).flat();
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));

  return geometry;
}

function piece(shapes: BufferGeometry[], material: Material) {
  const mesh = new Mesh(mergeGeometries(shapes), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

function hairs(blobs: Blob<string>[], material: Material) {
  const shapes = blobs.map((blob) => {
    const geometry = shape(blob, 5);
    const count = geometry.getAttribute("position").count;
    const length = Math.max(...blob.size) * 0.3 + 0.045;
    geometry.setAttribute(
      "wool",
      new Float32BufferAttribute(
        Array.from({ length: count }, () => length),
        1,
      ),
    );

    return geometry;
  });

  const merged = mergeGeometries(shapes);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(merged.index);

  for (const [name, attribute] of Object.entries(merged.attributes))
    geometry.setAttribute(name, attribute);
  geometry.instanceCount = rabbitLayers;
  const mesh = new Mesh(geometry, material);
  mesh.name = "fluff";
  mesh.receiveShadow = true;

  return mesh;
}

/** Smooth bunnies whose fine hair is drawn in layers, like the wool of the sheep. */
export const rabbits = (fluff: Material) =>
  looks.map(
    (look) => () =>
      buildRabbit(look, (blobs) => {
        const node = new Group();
        const hairy = blobs.filter(({ kind }) => kind === "fluff");
        const smooth = blobs.filter(({ kind }) => kind !== "bead");
        const beads = blobs.filter(({ kind }) => kind === "bead");
        node.add(
          piece(
            smooth.map((blob) => shape(blob, 4, blob.kind === "fluff" ? 0.8 : 1)),
            skin,
          ),
        );

        if (beads.length)
          node.add(
            piece(
              beads.map((blob) => shape(blob, 2)),
              wet,
            ),
          );

        if (hairy.length) node.add(hairs(hairy, fluff));

        return node;
      }),
  );
