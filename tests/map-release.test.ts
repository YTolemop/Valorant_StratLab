import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { boardPoint, viewPoint, viewHeading } from "../src/board-coordinates";
import { agentFloors, agentGround, registerPlacement } from "../src/placement";
import {
  BoardSchema,
  createBlankBoard,
  headingToYaw,
  toMap,
} from "../src/domain";
import { MAPS } from "../src/maps";
import labelPositions from "../src/map-label-positions.json";
import { applyMapMaterials } from "../src/viewer/map-materials";
import { installMapLighting } from "../src/viewer/map-lighting";

it("keeps positions and headings aligned through every map orientation and side flip", () => {
  const u = 0.24;
  const v = 0.63;
  for (let turns = 0; turns < 4; turns++) {
    for (const flipped of [false, true]) {
      const view = viewPoint(u, v, flipped, turns);
      const board = boardPoint(view.x, view.y, flipped, turns);
      expect(board.u).toBeCloseTo(u);
      expect(board.v).toBeCloseTo(v);
      const forward = viewPoint(u, v - 0.01, flipped, turns);
      const angle =
        (Math.atan2(forward.x - view.x, -(forward.y - view.y)) * 180) / Math.PI;
      expect(
        Math.cos(((angle - viewHeading(0, flipped, turns)) * Math.PI) / 180),
      ).toBeCloseTo(1);
    }
  }
});

it("uses the upper height by default for new maps while honoring an explicit lower height", () => {
  const map = "two-floor-fixture";
  registerPlacement(map, {
    version: 2,
    step: 0.25,
    x0: 0,
    z0: 0,
    width: 2,
    depth: 2,
    cells: { 0: [100, 450], 1: [100, 450], 2: [100, 450], 3: [100, 450] },
  });
  expect(agentFloors(0.1, 0.1, map)).toEqual([1, 4.5]);
  expect(agentGround(0.1, 0.1, null, 1, map)).toBe(4.5);
  expect(agentGround(0.1, 0.1, 1, null, map)).toBe(1);
  expect(agentGround(2, 2, null, null, map)).toBeNull();
});

it("rejects map ids and revisions that are absent from the release catalog", () => {
  const board = createBlankBoard();
  expect(BoardSchema.safeParse({ ...board, mapId: "draft-map" }).success).toBe(
    false,
  );
  expect(
    BoardSchema.safeParse({ ...board, mapRevision: "different-revision" })
      .success,
  ).toBe(false);
});

it("projects the authored Summit spawn label without moving its source region", () => {
  const summit = MAPS.find((map) => map.id === "summit")!;
  const original = summit.callouts!.find(
    ({ en }) => en === "Attacker Side Spawn",
  )!;
  const [x, z] = labelPositions.summit[original.en as "Attacker Side Spawn"];
  const authored = toMap(x / 100, z / 100, summit.id);
  const center = toMap(original.x / 100, original.y / 100, summit.id);
  expect([
    Math.floor(authored.u * 1024),
    Math.floor(authored.v * 1024),
  ]).toEqual([502, 921]);
  expect([Math.floor(center.u * 1024), Math.floor(center.v * 1024)]).toEqual([
    40, 917,
  ]);
});

it("maps the actual Three.js viewing direction to the board facing angle", () => {
  const up = new THREE.Vector3(0, 1, 0);
  for (const map of MAPS) {
    for (const heading of [0, 90, 180, 270]) {
      const sight = new THREE.Vector3(0, 0, -1).applyAxisAngle(
        up,
        headingToYaw(heading),
      );
      const a = toMap(0, 0, map.id);
      const b = toMap(sight.x, sight.z, map.id);
      for (const flipped of [false, true]) {
        const p = viewPoint(a.u, a.v, flipped, map.clockwiseTurns);
        const q = viewPoint(b.u, b.v, flipped, map.clockwiseTurns);
        const screenAngle = Math.atan2(q.x - p.x, p.y - q.y);
        expect(
          Math.cos(
            screenAngle -
              (viewHeading(heading, flipped, map.clockwiseTurns) * Math.PI) /
                180,
          ),
        ).toBeCloseTo(1);
      }
    }
  }
});

it("uses the exported effect mask and tint while preserving regular surface textures", async () => {
  const noise = new THREE.Texture<HTMLImageElement>();
  const load = vi
    .spyOn(THREE.TextureLoader.prototype, "loadAsync")
    .mockResolvedValue(noise);
  try {
    const flow = new THREE.Texture();
    flow.name = "FlowMap_1_TEXB";
    const mist = new THREE.MeshStandardMaterial({
      name: "M_Jam_Water_Mist_Overlay_Flat.001",
      map: flow,
    });
    const tile = new THREE.MeshStandardMaterial({
      name: "Stone tile",
      map: new THREE.Texture(),
    });
    const originalTileMap = tile.map;
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(undefined, mist), new THREE.Mesh(undefined, tile));
    await applyMapMaterials(scene, "lotus");
    expect(load).toHaveBeenCalledExactlyOnceWith(
      "/map-materials/Noise_01_TEX.png",
    );
    expect(mist.map).toBeNull();
    expect(mist.alphaMap).toBe(noise);
    expect(mist.color.g).toBeCloseTo(0.5);
    expect(mist.depthWrite).toBe(false);
    expect(tile.map).toBe(originalTileMap);
  } finally {
    load.mockRestore();
  }
});

it("restores Fracture canyon sand without recoloring other surfaces", async () => {
  const sand = new THREE.Texture();
  sand.name = "Sand_M6_BeachSandSmooth_DF.002";
  const name = "Sand_M7_WaveyDunesCanyonB_MI.001.003";
  const ground = new THREE.MeshStandardMaterial({
    name,
    map: sand,
    vertexColors: true,
  });
  const colored = ground.clone();
  colored.color.setRGB(0.4, 0.3, 0.2);
  const other = ground.clone();
  other.map = new THREE.Texture();
  other.map.name = "Blank_M0_DF";
  const group = new THREE.Group();
  for (const m of [ground, colored, other])
    group.add(new THREE.Mesh(undefined, m));

  expect((await applyMapMaterials(group, "lotus")).tinted).toBe(0);
  expect((await applyMapMaterials(group, "fracture")).tinted).toBe(1);
  expect(ground.color.toArray()).toEqual([0.208333, 0.13411, 0.061764]);
  expect(ground.color.getHexString()).toBe("7e6646");
  expect(ground.map).toBe(sand);
  expect(ground.vertexColors).toBe(true);
  expect(colored.color.toArray()).toEqual([0.4, 0.3, 0.2]);
  expect(other.color.getHexString()).toBe("ffffff");
  expect((await applyMapMaterials(group, "fracture")).tinted).toBe(0);
});

it("distinguishes referenced USD slots from unrelated numbered materials", async () => {
  const texture = new THREE.Texture();
  texture.name = "Sand_M8_SandJamWavy_DF";
  const tile = new THREE.MeshStandardMaterial({
    name: "Tile_M11_Temple_MI_1.002",
    map: texture,
  });
  const unrelated = tile.clone();
  unrelated.name = "Tile_M11_Temple_MI_999";
  const group = new THREE.Group();
  group.add(new THREE.Mesh(undefined, tile), new THREE.Mesh(undefined, unrelated));
  expect((await applyMapMaterials(group, "lotus")).tinted).toBe(1);
  expect(tile.color.toArray()).toEqual([0.770833, 0.583905, 0.425564]);
  expect(unrelated.color.getHexString()).toBe("ffffff");
});

it("restores a dropped surface tint only for its verified material and texture", async () => {
  const base = new THREE.Texture();
  base.name = "Brick_M10_LongBricks_DF";
  const wall = new THREE.MeshStandardMaterial({
    name: "Brick_M10_LongBrickBlendPlaster_MI.038",
    map: base,
  });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(undefined, wall));
  expect(await applyMapMaterials(group, "haven")).toEqual({
    tinted: 1,
    effects: 0,
    unlitSky: 0,
    procedural: 0,
  });
  expect(wall.map).toBe(base);
  expect(wall.color.toArray()).toEqual([0.3125, 0.24861, 0.198534]);
  expect((await applyMapMaterials(group, "haven")).tinted).toBe(0);
});

it("uses the authored unlit sky only for its matching map and texture", async () => {
  const texture = new THREE.Texture();
  texture.name = "Skybox_0_M0_Rook_DF";
  const lit = new THREE.MeshStandardMaterial({
    name: "Skybox_0_M0_MI_2",
    map: texture,
    side: THREE.BackSide,
    color: 0xffffff,
  });
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    undefined,
    lit,
  );
  const scene = new THREE.Group().add(mesh);
  expect((await applyMapMaterials(scene, "summit")).unlitSky).toBe(0);
  expect(mesh.material).toBe(lit);
  expect((await applyMapMaterials(scene, "corrode")).unlitSky).toBe(1);
  const sky = mesh.material as THREE.MeshBasicMaterial;
  expect(sky.isMeshBasicMaterial).toBe(true);
  expect(sky.map).toBe(texture);
  expect(sky.side).toBe(THREE.BackSide);
  expect(sky.color.r).toBeCloseTo(0.911424 * 0.8);
});

it("keeps opaque geometry separate from procedural materials that exported as white solids", async () => {
  const caustics = new THREE.Mesh(
    undefined,
    new THREE.MeshStandardMaterial({
      name: "M_Foxtrot_Caustics_Pyramids.001",
    }),
  );
  const water = new THREE.Mesh(
    undefined,
    new THREE.MeshStandardMaterial({
      name: "M_Foxtrot_Water_Pyramid",
      normalMap: new THREE.Texture(),
    }),
  );
  const trim = new THREE.Mesh(
    undefined,
    new THREE.MeshStandardMaterial({
      name: "Metal_M10_GroundTrimVents_MI",
    }),
  );
  const scene = new THREE.Group().add(caustics, water, trim);
  expect((await applyMapMaterials(scene, "breeze")).procedural).toBe(2);
  expect(caustics.visible).toBe(false);
  expect(trim.visible).toBe(true);
  expect(water.visible).toBe(true);
  expect(water.material.transparent).toBe(true);
  expect(water.material.depthWrite).toBe(false);
  expect(water.material.opacity).toBe(0.4);
  expect(water.material.color.toArray()).toEqual([0.163031, 0.333, 0.304672]);
});

it("hides opaque capsule glows on affected maps while retaining the nearby screen", async () => {
  for (const map of [
    "abyss",
    "breeze",
    "corrode",
    "icebox",
    "pearl",
    "summit",
    "sunset",
  ]) {
    const glow = new THREE.Mesh(
      undefined,
      new THREE.MeshStandardMaterial({ name: "M_Flat_CapsuleGlow.057" }),
    );
    const screen = new THREE.Mesh(
      undefined,
      new THREE.MeshStandardMaterial({
        name: "Monitor_2_M0_KingdomScreenGreenB_MI",
      }),
    );
    const scene = new THREE.Group().add(glow, screen);
    if (map === "summit") {
      const singleSided = glow.clone();
      singleSided.material = glow.material.clone();
      singleSided.material.name = "M_Flat_CapsuleGlow_SingleSided.001";
      scene.add(singleSided);
    }
    await applyMapMaterials(scene, map);
    expect(glow.visible).toBe(false);
    expect(screen.visible).toBe(true);
    if (map === "summit") expect(scene.children[2].visible).toBe(false);
  }
});

it("reuses Summit's matching stone textures only for the placeholder material", async () => {
  const texture = (name: string) =>
    Object.assign(new THREE.Texture(), { name });
  const diffuse = texture("Ground_M0_LargeStoneBrick_DF");
  const packed = texture("Ground_M0_LargeStoneBrick_MRA");
  const donor = new THREE.MeshStandardMaterial({
    name: "Ground_M0_LargeStoneBrick_MI_V5_MRA.002",
    map: diffuse,
    roughnessMap: packed,
    metalnessMap: packed,
  });
  const defaultBase = texture("Default_Base");
  const defaultMra = texture("Default_MRA");
  const defaultBaseDispose = vi.spyOn(defaultBase, "dispose");
  const defaultMraDispose = vi.spyOn(defaultMra, "dispose");
  const brick = new THREE.MeshStandardMaterial({
    name: "Ground_M0_LargeStoneBrick_NoBlend_MI_V5",
    map: defaultBase,
    roughnessMap: defaultMra,
    metalnessMap: defaultMra,
  });
  const other = new THREE.MeshStandardMaterial({ map: defaultBase });
  const scene = new THREE.Group().add(
    new THREE.Mesh(undefined, brick),
    new THREE.Mesh(undefined, donor),
    new THREE.Mesh(undefined, other),
  );
  await applyMapMaterials(scene, "icebox");
  expect(brick.map).toBe(defaultBase);
  await applyMapMaterials(scene, "summit");
  expect(brick.map).toBe(diffuse);
  expect(brick.roughnessMap).toBe(packed);
  expect(brick.metalnessMap).toBe(packed);
  expect(other.map).toBe(defaultBase);
  expect(defaultBaseDispose).not.toHaveBeenCalled();
  expect(defaultMraDispose).toHaveBeenCalledOnce();
});

it("uses the authored fireplace frame in place of the raw LCD mask", async () => {
  const mask = Object.assign(new THREE.Texture(), { name: "LCDScreenRGB_TEX" });
  const flame = new THREE.Texture<HTMLImageElement>();
  const load = vi
    .spyOn(THREE.TextureLoader.prototype, "loadAsync")
    .mockResolvedValue(flame);
  try {
    const material = new THREE.MeshStandardMaterial({
      name: "Winter_0_M0_ScreenFireplaceFire_MI.001",
      map: mask,
      transparent: true,
    });
    const scene = new THREE.Group().add(new THREE.Mesh(undefined, material));
    await applyMapMaterials(scene, "icebox");
    expect(load).toHaveBeenCalledExactlyOnceWith(
      "/map-materials/Winter_0_M0_ScreenFireplaceFlames_Frame.png",
    );
    expect(material.map).toBe(flame);
    expect(material.emissiveMap).toBe(flame);
    expect(flame.flipY).toBe(false);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
  } finally {
    load.mockRestore();
  }
});

it("uses the standard map light without swapping its axes or flattening its color", () => {
  const lotus = new THREE.Scene();
  installMapLighting(lotus, "lotus");
  const sun = lotus.getObjectByName("Light_Source") as THREE.DirectionalLight;
  const rotation = new THREE.Quaternion(
    0.25395632,
    0.06630328,
    0.07641025,
    0.96191037,
  ).normalize();
  const source = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
  expect(
    sun.position.distanceTo(new THREE.Vector3(source.x, source.z, -source.y)),
  ).toBeLessThan(1e-7);
  expect(sun.color.toArray()).toEqual([1, 0.7921569, 0.58431375]);
  const summit = new THREE.Scene();
  installMapLighting(summit, "summit");
  expect(
    summit.getObjectByName("DirectionalLight_Aurora_FillLight"),
  ).toBeDefined();
});

it("keeps Bind's authored Bath light over the tile passage", () => {
  const scene = new THREE.Scene();
  installMapLighting(scene, "bind");
  const lamp = scene.getObjectByName("RectLight20") as THREE.RectAreaLight;
  expect(lamp.isRectAreaLight).toBe(true);
  expect(
    lamp.position.distanceTo(new THREE.Vector3(91.2796, 4.01, 47.15321)),
  ).toBeLessThan(1e-6);
  expect(lamp.color.toArray()).toEqual([1, 0.78431374, 0.57254905]);
  expect(lamp.width).toBeCloseTo(1.2257755);
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(
    lamp.quaternion,
  );
  expect(direction.length()).toBeCloseTo(1);
  expect(direction.y).toBeLessThan(0);
});

it("uses Split light-shaft gradients only as an additive opacity mask", async () => {
  const mask = new THREE.Texture();
  mask.name = "GradientVertB_TEX";
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    undefined,
    new THREE.MeshStandardMaterial({ name: "MI_LS_Bonsai_12.003", map: mask }),
  );
  await applyMapMaterials(new THREE.Group().add(mesh), "split");
  const beam = mesh.material as THREE.MeshBasicMaterial;
  expect(beam.map).toBeNull();
  expect(beam.alphaMap).toBe(mask);
  expect(beam.blending).toBe(THREE.AdditiveBlending);
  expect(beam.depthWrite).toBe(false);
});

it("suppresses untextured effect meshes only on the source map", async () => {
  const mesh = new THREE.Mesh(
    undefined,
    new THREE.MeshStandardMaterial({
      name: "M_Juliett_Radianite_FakeLight.012",
    }),
  );
  const group = new THREE.Group().add(mesh);
  await applyMapMaterials(group, "haven");
  expect(mesh.visible).toBe(true);
  await applyMapMaterials(group, "sunset");
  expect(mesh.visible).toBe(false);
});
