import { Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from "three";
import { buildRabbit, type Blob, type Palette } from "../rabbit.ts";
import { sewing, type Detail } from "./sewing.ts";

const base = { inner: "#f58f8f", eye: "#17120f", nose: "#ee6f9c", glint: "#ffffff" };

const looks: readonly Palette<string>[] = [
  { ...base, coat: "#ffffff", face: "#fff3dc" },
  { ...base, coat: "#d8d6e6", face: "#9a98ba" },
  { ...base, coat: "#f8dcae", face: "#efb65c" },
  { ...base, coat: "#9a5a34", face: "#5f3421", size: 0.85 },
];

const details = new WeakMap<BufferGeometry, Detail>();

export const rabbits = (material: Material) =>
  looks.map(
    (look) => () =>
      buildRabbit(look, (blobs: Blob<string>[]) => {
        const work = sewing([], 0.055);

        for (const { kind, tint, at, size } of blobs) {
          const piece = { at, color: tint, hold: "" };

          if (kind === "bead") work.ball(size, { ...piece, stitch: "bead", sides: 10 });
          else work.ball(size, piece);

          if (kind !== "fluff") continue;
          const large = Math.max(...size) > 0.3;
          work.fleece({
            ...piece,
            size,
            spacing: large ? 0.092 : 0.075,
            loop: large ? 0.068 : 0.042,
            yarn: large ? 0.024 : 0.017,
          });
        }

        const { geometry, detail } = work.finish();
        details.set(geometry, detail);
        const mesh = new Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        return mesh;
      }),
  );

const closeView = 14;

/** Draws coarse loops far away and none for shadows, like the other toys. */
export function showDetail(rabbit: Object3D) {
  const place = new Vector3();

  rabbit.traverse((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    const geometry: BufferGeometry = mesh.geometry;
    const { near, body, far } = details.get(geometry)!;

    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      const close = camera.position.distanceTo(mesh.getWorldPosition(place)) < closeView;
      geometry.setDrawRange(close ? 0 : near, close ? near + body : body + far);
    };

    mesh.onBeforeShadow = () => geometry.setDrawRange(near, body);
  });
}
