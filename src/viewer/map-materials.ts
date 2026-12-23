import * as THREE from "three";
import measuredMetalness from "./map-metalness.json";
import authoredEffects from "./map-effect-materials.json";
import proceduralPreviews from "./map-procedural-materials.json";
import authoredSky from "./map-sky-materials.json";
import authoredSurfaceTints from "./map-surface-tints.json";

const effects: Record<
  string,
  { mask: string; color: number[] | null; additive: boolean }
> = authoredEffects;
const surfaceTints: Record<
  string,
  Record<string, number[]>
> = authoredSurfaceTints;
const skyMaterials: Record<string, Record<string, number>> = authoredSky;
const proceduralMaterials: Record<
  string,
  Record<
    string,
    | null
    | { color: number[]; opacity: number }
    | { color: number[]; extinctionPerMeter: number }
  >
> = proceduralPreviews;
const baseName = (name: string) => name.replace(/\.\d+$/, "");

// These local GLBs store [1, occlusion, roughness] instead of glTF ORM.
// The omitted metalness is estimated from the original red-channel mean.
// Only names verified against the source by verify-map-channels.py qualify.
export function repairPackedSurface(material: THREE.MeshStandardMaterial) {
  const packed = material.roughnessMap;
  if (material.customProgramCacheKey() === "stratlab-packed-roughness-b-v1")
    return false;
  if (!packed || packed !== material.metalnessMap) return false;
  const key = baseName(packed.name);
  if (!Object.hasOwn(measuredMetalness, key)) return false;
  material.metalness *=
    measuredMetalness[key as keyof typeof measuredMetalness];

  material.onBeforeCompile = (shader) => {
    // Without reflections, a fully metallic surface under hemisphere light
    // becomes black. Keep part of its diffuse response in this preview.
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <metalnessmap_fragment>",
        `#ifdef USE_ENVMAP
       float metalnessFactor = metalness;
       #else
       float metalnessFactor = min(metalness, 0.55);
       #endif`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        THREE.ShaderChunk.roughnessmap_fragment.replace(
          "texelRoughness.g",
          "texelRoughness.b",
        ),
      );
  };
  material.customProgramCacheKey = () => "stratlab-packed-roughness-b-v1";
  material.needsUpdate = true;
  return true;
}

export async function applyMapMaterials(scene: THREE.Object3D, mapId: string) {
  const materials = new Set<THREE.MeshStandardMaterial>();
  const meshMaterials = new Set<THREE.Material>();
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]) {
      meshMaterials.add(material);
      const standard = material as THREE.MeshStandardMaterial;
      if (standard.isMeshStandardMaterial) materials.add(standard);
    }
  });

  let tinted = 0;
  let procedural = 0;
  let unlitSky = 0;
  const tints = surfaceTints[mapId];
  const basicMaterials = new Map<THREE.Material, THREE.MeshBasicMaterial>();
  const suppressed = new Set<THREE.Material>();
  const replaced = new Set<THREE.Texture>();
  if (mapId === "haven") {
    const basalt = [...materials].filter(
      (material) =>
        baseName(material.name) === "Basalt_0_EmissiveBlendA_MI" &&
        !material.map &&
        baseName(material.normalMap?.name ?? "") ===
          "Basalt_0_M0_MediumChunkB_NM",
    );
    if (basalt.length) {
      const diffuse = await new THREE.TextureLoader()
        .loadAsync("/map-materials/Basalt_0_M0_MediumChunkB_DF.png")
        .catch(() => null);
      if (diffuse) {
        // The source material uses Texture A with a repeat of 4.5.
        diffuse.name = "Basalt_0_M0_MediumChunkB_DF";
        diffuse.colorSpace = THREE.SRGBColorSpace;
        diffuse.flipY = false;
        diffuse.wrapS = diffuse.wrapT = THREE.RepeatWrapping;
        diffuse.repeat.set(4.5, 4.5);
        diffuse.needsUpdate = true;
        for (const material of basalt) {
          material.map = diffuse;
          material.color.set(0xffffff);
          material.needsUpdate = true;
          tinted++;
        }
      }
    }
  }

  if (mapId === "icebox") {
    const fireplaces = [...materials].filter(
      (material) =>
        baseName(material.name) === "Winter_0_M0_ScreenFireplaceFire_MI" &&
        material.map?.name === "LCDScreenRGB_TEX",
    );
    if (fireplaces.length) {
      // Use a frame of the authored 4×4 flame sequence. The LCD mask by itself
      // displays its packed red, green and blue channels across the screen.
      const flame = await new THREE.TextureLoader().loadAsync(
        "/map-materials/Winter_0_M0_ScreenFireplaceFlames_Frame.png",
      );
      flame.name = "Winter_0_M0_ScreenFireplaceFlames_Frame";
      flame.colorSpace = THREE.SRGBColorSpace;
      flame.flipY = false;
      flame.needsUpdate = true;
      for (const material of fireplaces) {
        replaced.add(material.map!);
        material.map = flame;
        material.color.set(0x000000);
        material.emissive.set(0xffffff);
        material.emissiveMap = flame;
        material.depthWrite = false;
        material.needsUpdate = true;
      }
    }
  }
  // Summit's no-blend export has default inputs. The matching stone brick
  // variant in the same GLB already supplies the map's diffuse and packed MRA.
  if (mapId === "summit") {
    const brick = [...materials].find(
      (material) =>
        baseName(material.name) === "Ground_M0_LargeStoneBrick_MI_V5_MRA" &&
        material.map?.name === "Ground_M0_LargeStoneBrick_DF" &&
        material.roughnessMap?.name === "Ground_M0_LargeStoneBrick_MRA" &&
        material.metalnessMap === material.roughnessMap,
    );
    if (brick) {
      for (const material of materials) {
        if (
          baseName(material.name) !==
            "Ground_M0_LargeStoneBrick_NoBlend_MI_V5" ||
          material.map?.name !== "Default_Base"
        )
          continue;
        replaced.add(material.map);
        material.map = brick.map;
        if (
          material.roughnessMap?.name === "Default_MRA" &&
          material.metalnessMap === material.roughnessMap
        ) {
          replaced.add(material.roughnessMap);
          material.roughnessMap = brick.roughnessMap;
          material.metalnessMap = brick.metalnessMap;
        }
        material.needsUpdate = true;
      }
    }
  }
  for (const material of materials) repairPackedSurface(material);
  const replacements = [...materials].flatMap((material) => {
    const name = baseName(material.name);
    const texture = material.map;
    // Unreal particle planes have no billboard or additive shader in the GLB.
    // Their grayscale masks otherwise occlude streets as opaque rectangles.
    if (
      (name === "M_SpriteStack_DustMotes" &&
        texture?.name === "T_Dustmotes_2x2") ||
      (name === "M_Sprite_ConeLight" &&
        texture?.name === "NoiseDistortion_GS_01_TEX_Grayscale") ||
      (/^M_Sprite_(ConeLight|GodRay|CapsuleGlow|RadialGlow)$|^M_SpriteStack_(DustMotes|FallingLeaves|FallingLeavesCreeper|FallingLeaves_Rook|FallingAntigravityLeaves|Flies_Swarming)$/.test(
        name,
      ) &&
        !material.transparent &&
        !material.alphaTest)
    ) {
      material.visible = false;
      suppressed.add(material);
      return [];
    }
    const preview = proceduralMaterials[mapId]?.[name];
    if (preview !== undefined && !texture && !material.transparent) {
      procedural++;
      if (preview === null) {
        material.visible = false;
        suppressed.add(material);
      } else if ("opacity" in preview) {
        const [red, green, blue] = preview.color;
        material.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
        material.opacity = preview.opacity;
        material.transparent = true;
        material.depthWrite = false;
        material.needsUpdate = true;
      } else {
        const [red, green, blue] = preview.color;
        const glass = new THREE.MeshBasicMaterial({
          name: material.name,
          color: new THREE.Color().setRGB(
            red,
            green,
            blue,
            THREE.LinearSRGBColorSpace,
          ),
          side: material.side,
          transparent: true,
          depthWrite: false,
          forceSinglePass: true,
        });
        // The source specifies extinction per centimeter. The manifest converts
        // it to meters so the underwater tint builds with distance to the dome.
        glass.onBeforeCompile = (shader) => {
          shader.uniforms.domeExtinction = {
            value: preview.extinctionPerMeter,
          };
          shader.vertexShader =
            "varying vec3 domeViewPosition;\n" +
            shader.vertexShader.replace(
              "#include <project_vertex>",
              "#include <project_vertex>\ndomeViewPosition = mvPosition.xyz;",
            );
          shader.fragmentShader =
            "varying vec3 domeViewPosition;\nuniform float domeExtinction;\n" +
            shader.fragmentShader.replace(
              "#include <alphatest_fragment>",
              "diffuseColor.a *= 1.0 - exp(-domeExtinction * length(domeViewPosition));\n#include <alphatest_fragment>",
            );
        };
        basicMaterials.set(material, glass);
      }
      return [];
    }
    if (!texture) return [];
    const recipe = effects[name];
    if (recipe && /^FlowMap[_\d]/i.test(texture.name)) {
      return [
        {
          material,
          recipe,
          flow: texture,
          key: `${recipe.mask}:${texture.channel}`,
        },
      ];
    }
    const key = `${name}|${baseName(texture.name)}`;
    const tint = tints?.[key];
    if (
      tint &&
      [material.color.r, material.color.g, material.color.b].every(
        (value) => Math.abs(value - 1) <= 0.0001,
      )
    ) {
      const [red, green, blue] = tint;
      material.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
      tinted++;
    }
    // The two dark Kingdom panel variants normally receive baked bounce
    // lighting. Keep their diffuse detail without changing other materials.
    if (
      ((mapId === "bind" && name === "Kingdom_0_M0_Metal_MI") ||
        (mapId === "icebox" && name === "Kingdom_0_M0_MetalFrost_MI")) &&
      baseName(texture.name) === "Kingdom_0_M0_Metal_DF" &&
      !material.envMap &&
      material.color.r === 1 &&
      material.color.g === 1 &&
      material.color.b === 1
    ) {
      material.color.multiplyScalar(2.8);
    }
    const brightness = skyMaterials[mapId]?.[key];
    if (
      brightness !== undefined &&
      !material.transparent &&
      !material.alphaTest
    ) {
      const unlit = new THREE.MeshBasicMaterial({
        name: material.name,
        color: material.color.clone().multiplyScalar(brightness),
        map: texture,
        side: material.side,
        vertexColors: material.vertexColors,
      });
      basicMaterials.set(material, unlit);
      unlitSky++;
    }
    return [];
  });
  if (basicMaterials.size || suppressed.size) {
    scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const entries = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      if (entries.every((material) => suppressed.has(material)))
        mesh.visible = false;
      else if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(
          (material) => basicMaterials.get(material) ?? material,
        );
      } else {
        mesh.material = basicMaterials.get(mesh.material) ?? mesh.material;
      }
    });
    for (const material of basicMaterials.keys()) material.dispose();
  }
  if (!replacements.length && !replaced.size)
    return { tinted, effects: 0, unlitSky, procedural };

  const loader = new THREE.TextureLoader();
  const masks = new Map<string, Promise<THREE.Texture>>();
  for (const { key, recipe, flow } of replacements) {
    if (masks.has(key)) continue;
    masks.set(
      key,
      loader.loadAsync(`/map-materials/${recipe.mask}`).then((texture) => {
        texture.name = recipe.mask;
        texture.colorSpace = THREE.NoColorSpace;
        texture.flipY = false;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.channel = flow.channel;
        texture.needsUpdate = true;
        return texture;
      }),
    );
  }
  const ready = await Promise.allSettled(masks.values());
  const failed = ready.find((load) => load.status === "rejected");
  if (failed) {
    for (const load of ready)
      if (load.status === "fulfilled") load.value.dispose();
    throw failed.reason;
  }

  for (const { material, recipe, flow, key } of replacements) {
    replaced.add(flow);
    if (material.alphaMap) replaced.add(material.alphaMap);
    material.map = null;
    material.alphaMap = await masks.get(key)!;
    if (recipe.color) {
      const [red, green, blue] = recipe.color;
      material.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
    }
    material.transparent = true;
    material.depthWrite = false;
    if (recipe.additive) material.blending = THREE.AdditiveBlending;
    material.needsUpdate = true;
  }
  for (const material of meshMaterials) {
    for (const value of Object.values(material))
      if (value instanceof THREE.Texture) replaced.delete(value);
  }
  for (const texture of replaced) texture.dispose();
  return {
    tinted,
    effects: replacements.length,
    unlitSky,
    procedural,
  };
}
