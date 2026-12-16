import { it, expect } from "vitest";
import * as THREE from "three";
import { surfacesAt, defaultSurface } from "../src/viewer/surfaces";
import { toMap } from "../src/domain";
it("finds distinct floors including instanced geometry and ignores nearby duplicate faces", () => {
  const scene = new THREE.Group(),
    geometry = new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
    material = new THREE.MeshBasicMaterial();
  for (const y of [3.8, 3.85]) {
    const floor = new THREE.Mesh(geometry, material);
    floor.position.y = y;
    scene.add(floor);
  }
  const bridge = new THREE.InstancedMesh(geometry, material, 1);
  bridge.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 8, 0));
  scene.add(bridge);
  scene.updateMatrixWorld(true);
  const p = toMap(0, 0),
    ys = surfacesAt(scene, p.u, p.v);
  expect(ys).toHaveLength(2);
  expect(ys[1]).toBeCloseTo(8);
  expect(defaultSurface(ys)).toBeCloseTo(3.85);
});
it("does not invent a floor outside the model", () => {
  const scene = new THREE.Group();
  const p = toMap(0, 0);
  expect(defaultSurface(surfacesAt(scene, p.u, p.v))).toBeNull();
});

it("uses grass-blended paving as ground and ignores vegetation and targeting helpers", () => {
  const scene = new THREE.Group();
  for (const [name, height] of [
    ["Dirt_M1_GravelSmallGrass_MI", 0.8],
    ["Stone_Old_FloorGrass_M0_MI.009", 1],
    ["Grass_M0_Cards_MI.037", 1.2],
    ["OmenFunLand_Ascent_Inst", 1.3],
    ["Plant_1_M1_MossOvergrowth_MI.040", 1.4],
    ["Plant_1_M0_MossOvergrown_MI.004", 1.5],
  ] as const) {
    const material = new THREE.MeshBasicMaterial();
    material.name = name;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
      material,
    );
    floor.position.y = height;
    scene.add(floor);
  }
  scene.updateMatrixWorld(true);
  const point = toMap(0, 0);
  expect(surfacesAt(scene, point.u, point.v)).toEqual([1]);
});

it("recognizes grass-blended paving including Ascent's arched brick tiles", () => {
  const scene = new THREE.Group();
  const names = [
    "Stone_M1_RoughStoneTilesGrassBlend_MI.002",
    "Stone_M0_DirtGrassBlend_MI_1",
    "Stone_M1_SquareTilesGrass_MI",
    "Blendable_M3_GravelGrass_MI.025",
    "Concrete_M7_GrassMossBlend_MI.005",
    "Brick_M13_ArcSmallTilesGrass_MI.001",
    "Stone_M1_RoughStoneTilesGrassBlendST_MI",
    "Stone_M2_DarkGrass_MI.001",
    "Stone_M0_LooseRoundStoneGrassBlend_MI",
    "Blendable_M3_GravelGrassSoftJAM_MI",
  ];
  for (const [index, name] of names.entries()) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ name }),
    );
    mesh.position.y = index + 1;
    scene.add(mesh);
  }
  scene.updateMatrixWorld(true);
  const point = toMap(0, 0);
  expect(surfacesAt(scene, point.u, point.v)).toEqual(names.map((_, i) => i + 1));
});
