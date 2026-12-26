import { BatchedMesh, Mesh, type BufferGeometry, type Material, type Object3D } from "three";

/**
 * Draws the moving parts of all animals together. Every joint is an instance of a shared
 * geometry, so the whole herd costs one draw call and one for its shadows. The objects
 * themselves only hold the pose and stay out of the scene.
 */
export function createCrowd(material: Material) {
  let vertices = 60_000;
  let places = 256;
  const batch = new BatchedMesh(places, vertices, 0, material);
  batch.castShadow = true;
  batch.receiveShadow = true;
  batch.frustumCulled = false;
  batch.perObjectFrustumCulled = false;
  batch.sortObjects = false;

  const known = new Map<BufferGeometry, number>();
  const members = new Map<Object3D, { mesh: Mesh; instance: number }[]>();

  function geometryId(geometry: BufferGeometry) {
    let id = known.get(geometry);

    if (id === undefined) {
      const needed = geometry.getAttribute("position").count;

      if (batch.unusedVertexCount < needed) {
        vertices = vertices * 2 + needed;
        batch.setGeometrySize(vertices, 0);
      }

      id = batch.addGeometry(geometry);
      known.set(geometry, id);
    }

    return id;
  }

  return {
    batch,
    add(object: Object3D) {
      const parts: { mesh: Mesh; instance: number }[] = [];

      object.traverse((mesh) => {
        if (!(mesh instanceof Mesh)) return;
        const geometry = geometryId(mesh.geometry);

        if (batch.instanceCount >= places) {
          places *= 2;
          batch.setInstanceCount(places);
        }

        parts.push({ mesh, instance: batch.addInstance(geometry) });
      });
      members.set(object, parts);
    },
    remove(object: Object3D) {
      for (const { instance } of members.get(object) ?? []) batch.deleteInstance(instance);
      members.delete(object);
    },
    /** Shows every part where its joint is now. */
    update() {
      for (const [object, parts] of members) {
        object.updateMatrixWorld();

        for (const { mesh, instance } of parts) {
          batch.setMatrixAt(instance, mesh.matrixWorld);
          batch.setVisibleAt(instance, mesh.visible);
        }
      }
    },
    dispose() {
      batch.dispose();
    },
  };
}
