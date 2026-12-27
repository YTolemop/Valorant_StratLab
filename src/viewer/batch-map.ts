import * as THREE from "three";
export type BatchStats = {
  beforeMeshes: number;
  afterMeshes: number;
  beforeMaterials: number;
  afterMaterials: number;
  mergedMeshes: number;
};
/** Batch same-material static objects without baking positions. This preserves the
 * original sub-millimeter layer offsets; mirrored meshes keep independent winding. */
export function batchStaticMap(
  source: THREE.Group,
  tileSize = 16,
  mergeNamedMaterials = true,
) {
  source.updateMatrixWorld(true);
  const result = new THREE.Group();
  result.name = "Batched map";
  const buckets = new Map<
    string,
    { material: THREE.Material; meshes: THREE.Mesh[] }
  >();
  const shared = new Map<string, THREE.Material>(),
    oldGeometries = new Set<THREE.BufferGeometry>(),
    oldMaterials = new Set<THREE.Material>();
  const keptGeometries = new Set<THREE.BufferGeometry>(),
    keptMaterials = new Set<THREE.Material>();
  const stats: BatchStats = {
    beforeMeshes: 0,
    afterMeshes: 0,
    beforeMaterials: 0,
    afterMaterials: 0,
    mergedMeshes: 0,
  };
  const copy = (mesh: THREE.Mesh) => {
    const node = mesh.clone(false);
    node.matrix.copy(mesh.matrixWorld);
    node.matrixAutoUpdate = false;
    result.add(node);
    keptGeometries.add(mesh.geometry);
    for (const m of Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material])
      keptMaterials.add(m);
  };
  source.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    oldGeometries.add(mesh.geometry);
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(
      (m) => oldMaterials.add(m),
    );
    if (!mesh.visible) return;
    stats.beforeMeshes++;
    if (
      mesh.userData.bindExitDoor ||
      Array.isArray(mesh.material) ||
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      Object.keys(mesh.geometry.morphAttributes).length
    ) {
      copy(mesh);
      return;
    }
    // Instances can share a source name but carry different vertex data,
    // base factors or diffuse textures after source material restoration.
    const m = mesh.material as THREE.Material & {
        color?: THREE.Color;
        map?: THREE.Texture | null;
      },
      key =
        (mergeNamedMaterials ? m.name.replace(/\.\d+$/, "") : m.uuid) +
        "|" +
        m.customProgramCacheKey() +
        "|" +
        m.side +
        "|" +
        m.transparent +
        "|" +
        m.alphaTest +
        "|" +
        m.vertexColors +
        "|" +
        (m.color?.toArray().join(",") ?? "") +
        "|" +
        (m.map?.uuid ?? "");
    let material = shared.get(key);
    if (!material) {
      material = m;
      shared.set(key, m);
    }
    mesh.material = material;
    if (material.transparent || mesh.matrixWorld.determinant() < 0) {
      copy(mesh);
      return;
    }
    const center = new THREE.Box3()
      .setFromObject(mesh)
      .getCenter(new THREE.Vector3());
    const layout = Object.entries(mesh.geometry.attributes)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([name, a]) =>
          `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`,
      )
      .join(",");
    const groupKey =
      key +
      "|" +
      Math.floor(center.x / tileSize) +
      "," +
      Math.floor(center.z / tileSize) +
      "|" +
      layout +
      "|" +
      !!mesh.geometry.index;
    let b = buckets.get(groupKey);
    if (!b) {
      b = { material, meshes: [] };
      buckets.set(groupKey, b);
    }
    b.meshes.push(mesh);
  });
  for (const b of buckets.values()) {
    if (b.meshes.length === 1) {
      copy(b.meshes[0]);
      continue;
    }
    const geometries = [...new Set(b.meshes.map((m) => m.geometry))];
    const vertices = geometries.reduce(
        (n, g) => n + g.attributes.position.count,
        0,
      ),
      indices = geometries.reduce((n, g) => n + (g.index?.count ?? 0), 0);
    const batch = new THREE.BatchedMesh(
      b.meshes.length,
      vertices,
      indices,
      b.material,
    );
    const ids = new Map<THREE.BufferGeometry, number>();
    for (const g of geometries) ids.set(g, batch.addGeometry(g));
    for (const mesh of b.meshes) {
      const id = batch.addInstance(ids.get(mesh.geometry)!);
      batch.setMatrixAt(id, mesh.matrixWorld);
    }
    batch.sortObjects = false;
    batch.computeBoundingBox();
    batch.computeBoundingSphere();
    batch.matrixAutoUpdate = false;
    result.add(batch);
    keptMaterials.add(b.material);
    stats.mergedMeshes += b.meshes.length;
  }
  result.updateMatrixWorld(true);
  stats.beforeMaterials = oldMaterials.size;
  stats.afterMaterials = keptMaterials.size;
  stats.afterMeshes = result.children.length;
  for (const g of oldGeometries) if (!keptGeometries.has(g)) g.dispose();
  for (const m of oldMaterials) if (!keptMaterials.has(m)) m.dispose();
  result.userData.batchStats = stats;
  return result;
}
