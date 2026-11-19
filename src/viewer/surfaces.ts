import * as THREE from "three";
import { toWorld, toMap } from "../domain";
import { isDecorativeSurface } from "./surface-materials";
const cache = new WeakMap<THREE.Object3D, Map<string, number[]>>();
export function surfacesAt(
  model: THREE.Object3D,
  u: number,
  v: number,
): number[] {
  let entries = cache.get(model);
  if (!entries) {
    entries = new Map();
    cache.set(model, entries);
  }
  const key = `${u.toFixed(6)},${v.toFixed(6)}`;
  if (entries.has(key)) return entries.get(key)!;
  const { x, z } = toWorld(u, v),
    ray = new THREE.Raycaster(
      new THREE.Vector3(x, 180, z),
      new THREE.Vector3(0, -1, 0),
    );
  const ys: number[] = [];
  for (const h of ray.intersectObject(model, true)) {
    if (!h.face || h.object.userData.ignoreSurface) continue;
    const mesh = h.object as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mat = mats[h.face.materialIndex ?? 0];
    if (isDecorativeSurface(mat?.name ?? "")) continue;
    const matrix = h.object.matrixWorld.clone();
    if (h.instanceId !== undefined) {
      const instance = new THREE.Matrix4();
      (h.object as THREE.InstancedMesh).getMatrixAt(h.instanceId, instance);
      matrix.multiply(instance);
    }
    const batchId = (h as THREE.Intersection & { batchId?: number }).batchId;
    if (batchId !== undefined) {
      const instance = new THREE.Matrix4();
      (h.object as THREE.BatchedMesh).getMatrixAt(batchId, instance);
      matrix.multiply(instance);
    }
    const normal = h.face.normal
      .clone()
      .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(matrix));
    if (
      normal.y > 0.6 &&
      h.point.y > -5 &&
      h.point.y < 18 &&
      !ys.some((y) => Math.abs(y - h.point.y) < 0.12)
    )
      ys.push(h.point.y);
  }
  ys.sort((a, b) => a - b);
  if (entries.size > 2000) entries.clear();
  entries.set(key, ys);
  return ys;
}
// Ascent's common ground is near 4 m in this export. Multi-level surfaces require user selection.
export function defaultSurface(ys: number[]): number | null {
  return ys.length
    ? ys.reduce((best, y) => (Math.abs(y - 4) < Math.abs(best - 4) ? y : best))
    : null;
}

// Render geometry is an approximation of game collision. Reject narrow decorative ledges
// using a player-sized footprint; do not raise the smoke by its entire sphere radius.
export function smokeSurface(
  model: THREE.Object3D,
  u: number,
  v: number,
): number | null {
  const candidates = surfacesAt(model, u, v),
    base = defaultSurface(candidates);
  if (base === null) return null;
  const footprint = [
    [-0.25, 0],
    [0.25, 0],
    [0, -0.25],
    [0, 0.25],
  ];
  const { x, z } = toWorld(u, v);
  for (const y of [...candidates].sort((a, b) => b - a)) {
    if (y < base - 0.15 || y > base + 6) continue;
    const supported = footprint.every(([dx, dz]) => {
      const p = toMap(x + dx, z + dz);
      return surfacesAt(model, p.u, p.v).some((h) => Math.abs(h - y) < 0.15);
    });
    if (supported) return y;
  }
  return base;
}
