import { expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  repairPackedSurface,
  applyMapMaterials,
} from "../src/viewer/map-materials";

it("uses verified roughness and metalness instead of the exported ORM layout", () => {
  const packed = Object.assign(new THREE.Texture(), {
    name: "Wood_M15_OldSplintered_MRA",
  });
  const wood = new THREE.MeshStandardMaterial({
    metalness: 1,
    roughnessMap: packed,
    metalnessMap: packed,
  });
  expect(repairPackedSurface(wood)).toBe(true);
  expect(wood.metalness).toBe(0);
  expect(repairPackedSurface(wood)).toBe(false);
  const shader = {
    fragmentShader:
      "#include <metalnessmap_fragment>\n#include <roughnessmap_fragment>",
  };
  wood.onBeforeCompile(
    shader as Parameters<typeof wood.onBeforeCompile>[0],
    {} as THREE.WebGLRenderer,
  );
  expect(shader.fragmentShader).toContain("texelRoughness.b");
  expect(shader.fragmentShader).not.toContain("texelRoughness.g");
  expect(shader.fragmentShader).toContain("min(metalness, 0.55)");
});
it("leaves unverified textures and independent metal maps unchanged", () => {
  const a = new THREE.Texture(),
    b = new THREE.Texture();
  const m = new THREE.MeshStandardMaterial({
    metalness: 0.85,
    metalnessMap: a,
    roughnessMap: a,
  });
  expect(repairPackedSurface(m)).toBe(false);
  a.name = "MRA_MRA";
  m.roughnessMap = b;
  expect(repairPackedSurface(m)).toBe(false);
  expect(m.metalness).toBe(0.85);
});
it("keeps walls visible while removing exported particle masks at Abyss Mid Catwalk", async () => {
  const mesh = (name: string, map: string) =>
    new THREE.Mesh(
      undefined,
      new THREE.MeshStandardMaterial({
        name,
        map: Object.assign(new THREE.Texture(), { name: map }),
        alphaTest: 0.5,
      }),
    );
  const dust = mesh("M_SpriteStack_DustMotes.012", "T_Dustmotes_2x2");
  const cone = mesh(
    "M_Sprite_ConeLight.049",
    "NoiseDistortion_GS_01_TEX_Grayscale",
  );
  const wall = mesh("Metal_M0_Panel", "T_Dustmotes_2x2");
  await applyMapMaterials(new THREE.Group().add(dust, cone, wall), "abyss");
  expect([dust.visible, cone.visible, wall.visible]).toEqual([
    false,
    false,
    true,
  ]);
});
it.each([
  ["bind", "Kingdom_0_M0_Metal_MI.049"],
  ["icebox", "Kingdom_0_M0_MetalFrost_MI.001"],
])(
  "restores diffuse detail only to the matching %s panels",
  async (id, name) => {
    const map = Object.assign(new THREE.Texture(), {
      name: "Kingdom_0_M0_Metal_DF",
    });
    const panel = new THREE.MeshStandardMaterial({ name, map });
    const other = new THREE.MeshStandardMaterial({ name: "Wall", map });
    const tinted = new THREE.MeshStandardMaterial({
      name,
      map,
      color: 0x353535,
    });
    const scene = new THREE.Group().add(
      ...[panel, other, tinted].map((m) => new THREE.Mesh(undefined, m)),
    );
    await applyMapMaterials(scene, id);
    const value = panel.color.r;
    expect(value).toBeGreaterThan(1);
    expect(other.color.r).toBe(1);
    expect(tinted.color.getHex()).toBe(0x353535);
    await applyMapMaterials(scene, id);
    expect(panel.color.r).toBe(value);
  },
);

it("restores only untinted Fracture canyon shells without vertex RGB", async () => {
  const group = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({
    name: "Shell_3_M0_AsiteCanyonBackWallA_MI.003",
    map: Object.assign(new THREE.Texture(), {name:"Shell_3_M0_AsiteCanyonBackWallA_DF"}),
  });
  const painted = shell.clone();
  painted.vertexColors = true;
  const other = shell.clone();
  other.map = new THREE.Texture();
  for(const m of [shell,painted,other]) group.add(new THREE.Mesh(undefined,m));
  expect((await applyMapMaterials(group,"fracture")).tinted).toBe(1);
  expect(shell.color.toArray()).toEqual([.246201,.090842,.05448]);
  expect(painted.color.getHex()).toBe(0xffffff);
  expect(other.color.getHex()).toBe(0xffffff);
  expect((await applyMapMaterials(group,"fracture")).tinted).toBe(0);
});
it("uses Summit cloud colors only for missing emerald shader inputs", async () => {
  const floor = new THREE.MeshStandardMaterial({
    name: "MI_Radianite_Emerald_Floor_02.002",
    color: new THREE.Color(0.8, 0.8, 0.8),
    vertexColors: true,
  });
  const crate = floor.clone();
  crate.name = "PLUM_Props_Crates_RadianiteCrystal_01_MI.001";
  const textured = floor.clone();
  textured.map = new THREE.Texture();
  const scene = new THREE.Group();
  for (const m of [floor, crate, textured]) scene.add(new THREE.Mesh(undefined, m));
  const clouds = new THREE.Texture<HTMLImageElement>();
  const loader = vi.spyOn(THREE.TextureLoader.prototype, "loadAsync").mockResolvedValue(clouds);
  try {
    await applyMapMaterials(scene, "summit");
    expect(floor.map).toBe(clouds);
    expect(crate.map).toBeNull();
    expect(textured.map).not.toBe(clouds);
  } finally {
    loader.mockRestore();
  }
  expect(floor.color.toArray()).toEqual([0, 0.082561, 0.083333]);
  expect(floor.vertexColors).toBe(true);
  expect(crate.color.toArray()).toEqual([0, 0.237776, 0.24]);
  expect(textured.color.toArray()).toEqual([0.8, 0.8, 0.8]);
});
