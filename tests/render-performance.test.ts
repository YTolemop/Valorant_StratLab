import { it, expect } from "vitest";
import * as THREE from "three";
import { batchStaticMap } from "../src/viewer/batch-map";
import { surfacesAt } from "../src/viewer/surfaces";
import { toMap } from "../src/domain";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
it("batches source-equivalent opaque meshes while preserving coordinates, triangles and mirrored support normals", () => {
  const source = new THREE.Group();
  for (const [x, name, scale] of [
    [3, "Stone_MI", 1],
    [6, "Stone_MI.001", -1],
    [9, "Stone_MI.002", 1],
  ] as const) {
    const mat = new THREE.MeshStandardMaterial();
    mat.name = name;
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, 4, 3);
    mesh.scale.x = scale;
    source.add(mesh);
  }
  const batched = batchStaticMap(source);
  expect(batched.userData.batchStats.beforeMeshes).toBe(3);
  expect(batched.userData.batchStats.afterMeshes).toBe(2);
  expect(batched.userData.batchStats.afterMaterials).toBe(1);
  const batch = batched.children.find(
    (o) => (o as THREE.BatchedMesh).isBatchedMesh,
  ) as THREE.BatchedMesh;
  expect(batch.instanceCount).toBe(2);
  for (const x of [3, 6]) {
    const p = toMap(x, 3);
    expect(surfacesAt(batched, p.u, p.v)[0]).toBeCloseTo(4);
  }
});
it("keeps transparent meshes independently sortable and does not include hidden repair overlays", () => {
  const source = new THREE.Group(),
    material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 });
  material.name = "Glass";
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    mesh.position.x = i;
    source.add(mesh);
  }
  const hidden = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
  );
  hidden.visible = false;
  source.add(hidden);
  const result = batchStaticMap(source);
  expect(result.children).toHaveLength(2);
  expect(
    result.children.every((o) => (o as THREE.Mesh).material === material),
  ).toBe(true);
});
it("ships every optimized map texture and retains original fallback paths with lower decoded-memory estimates", () => {
  const base = path.join(process.cwd(), "public/maps/ascent"),
    delivery = JSON.parse(
      readFileSync(path.join(base, "texture-delivery.json"), "utf8"),
    ),
    manifest = JSON.parse(
      readFileSync(path.join(base, "material-shaders.json"), "utf8"),
    ),
    report = JSON.parse(
      readFileSync(path.join(base, "texture-optimization-report.json"), "utf8"),
    );
  expect(Object.keys(delivery.images)).toHaveLength(919);
  for (const [key, value] of Object.entries(delivery.images) as [
    string,
    any,
  ][]) {
    expect(existsSync(path.join(base, value.uri))).toBe(true);
    expect(existsSync(path.join(base, manifest.images[key].uri))).toBe(true);
    expect(Math.max(...value.size)).toBeLessThanOrEqual(
      manifest.images[key].colorspace === "sRGB" ? 512 : 256,
    );
  }
  expect(report.optimizedRgbaMipMiB).toBeLessThan(
    report.originalRgbaMipMiB * 0.5,
  );
});

it("keeps differently painted duplicates separate in the batched map", () => {
  const group = new THREE.Group();
  for(const [i,color] of [0xffffff,0x885542].entries()){
    const m=new THREE.MeshStandardMaterial({name:"Wall_MI.00"+i,color});
    group.add(new THREE.Mesh(new THREE.BoxGeometry(),m));
  }
  expect(batchStaticMap(group).userData.batchStats.afterMaterials).toBe(2);
});
