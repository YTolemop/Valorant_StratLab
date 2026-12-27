import * as THREE from "three";
import measuredMetalness from "./map-metalness.json";
import authoredEffects from "./map-effect-materials.json";
import proceduralPreviews from "./map-procedural-materials.json";
import missingVfx from "./map-missing-vfx.json";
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
// Linear Color parameters from Jam and Infinity fog material exports.
const fogColor: Record<string, [number, number, number]> = {
  M_Jam_FogCard_ASite: [0.33, 0.571999, 0.6],
  M_Infinity_FogCard_SecodaryWaterfalls: [0.27604166, 0.40048596, 0.5520833],
  M_Infinity_FogCard_MainGreen: [0.14026497, 0.776042, 0.6709751],
};
const baseName = (name: string) => name.replace(/(?:\.\d+)+$/, "");

// These local GLBs store [1, occlusion, roughness] instead of glTF ORM.
// The omitted metalness is estimated from the original red-channel mean.
// Only names verified against the source by verify-map-channels.py qualify.
export function repairPackedSurface(material: THREE.MeshStandardMaterial) {
  const packed = material.roughnessMap;
  if (material.customProgramCacheKey().startsWith("stratlab-packed-roughness-b-v1"))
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
  const unavailable = new Set(
    (missingVfx as Record<string, string[]>)[mapId] ?? [],
  );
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
  if (mapId === "corrode") {
    const panels = [...materials].find(
      (m) => m.map?.name === "Metal_M0_ScrapJunkPanelsA_DF",
    );
    for (const m of materials) {
      if (
        panels &&
        !m.map &&
        baseName(m.name) === "Metal_M0_ScrapJunkPanels_BlendOverlayA_MI"
      ) {
        m.map = panels.map;
        m.color.setRGB(0.958333, 0.866245, 0.823568);
      }
    }
  }
  if (mapId === "split") {
    // The water shader's base texture is also embedded for the adjoining mud.
    const mud = [...materials].find(m => m.map?.name === "Mud_M0_DF")?.map;
    if (mud) for (const material of materials) {
      if (baseName(material.name) !== "Mud_Water" || material.map) continue;
      material.map = mud;
      material.color.setRGB(1,1,1);
      material.needsUpdate = true;
    }
  }
  // Summit's no-blend export has default inputs. The matching stone brick
  // variant in the same GLB already supplies the map's diffuse and packed MRA.
  if (mapId === "summit") {
    // The GLB omits the emerald shader. Use its linear Cloud Color A
    // for the static surface, retaining the authored vertex mask.
    const emerald: Record<string, [number, number, number]> = {
      MI_Rad_Roof_Playspace_01: [0.0, 0.113521, 0.114583],
      MI_Rad_Roof_Trim_Vista_01: [0.0, 0.04128, 0.041667],
      MI_Rad_Roof_Vista_01: [0.0, 0.113725, 0.113725],
      MI_Radianite_Emerald_Floor_01: [0.0, 0.113521, 0.114583],
      MI_Radianite_Emerald_Floor_02: [0.0, 0.082561, 0.083333],
      MI_Radianite_Emerald_Roof_01_Btm: [0.0, 0.113521, 0.114583],
      MI_Radianite_Emerald_Roof_01_Top: [0.009435, 0.44, 0.259155],
      M_Radianite_Emerald_Light01: [0.0, 0.190922, 0.192708],
      PLUM_Props_Crates_RadianiteCrystal_01_MI: [0.0, 0.237776, 0.24],
    };
    const emeraldFloors: THREE.MeshStandardMaterial[] = [];
    for (const m of materials) {
      const name = baseName(m.name);
      if (!Object.hasOwn(emerald, name) || m.map || m.transparent) continue;
      if (m.color.toArray().some(channel => Math.abs(channel - 0.8) > 1e-5)) continue;
      m.color.setRGB(...emerald[name]);
      if (name.startsWith("MI_Radianite_Emerald_Floor_")) emeraldFloors.push(m);
      tinted++;
    }
    if (emeraldFloors.length) {
      // Static modulation from the parent shader's cloud texture.
      const clouds = await new THREE.TextureLoader()
        .loadAsync("/map-materials/opal_nebula_01.png")
        .catch(() => null);
      if (clouds) {
        clouds.name = "opal_nebula_01";
        clouds.flipY = false;
        clouds.wrapS = clouds.wrapT = THREE.RepeatWrapping;
        clouds.repeat.setScalar(1.001994);
        for (const floor of emeraldFloors) {
          floor.map = clouds;
          floor.needsUpdate = true;
        }
      }
    }
    // The floor symbol is an additive overlay, never an opaque floor.
    const symbols = [...materials].filter(m =>
      baseName(m.name) === "M_Plummet_FloorSymbol_Glow" && !m.map);
    if (symbols.length) {
      const mask = await new THREE.TextureLoader()
        .loadAsync("/map-materials/T_Plummet_FloorSymbol_Glow.png")
        .catch(() => null);
      for (const symbol of symbols) {
        if (!mask) {
          suppressed.add(symbol);
          symbol.visible = false;
          continue;
        }
        mask.flipY = false;
        mask.wrapS = mask.wrapT = THREE.RepeatWrapping;
        mask.name = "T_Plummet_FloorSymbol_Glow";
        basicMaterials.set(symbol,new THREE.MeshBasicMaterial({
          name:symbol.name, alphaMap:mask,
          color:new THREE.Color(0.005,0.125,0.115),
          // Distribute the glow across the 16 sprite layers.
          blending:THREE.AdditiveBlending,transparent:true,opacity:1/16,
          depthWrite:false,side:symbol.side,forceSinglePass:true,
        }));
      }
    }
    // Plummet's monastery mesh retains UVs but lost its masked vista atlas.
    const card = [...materials].find(
      (m) => m.name === "M_Plummet_Vista_MonasteryCard",
    );
    if (card && !card.map) {
      const vista = await new THREE.TextureLoader()
        .loadAsync("/map-materials/Vista_M0_Card_01_DF.png")
        .catch(() => null);
      if (vista) {
        vista.flipY = false;
        vista.wrapS = vista.wrapT = THREE.RepeatWrapping;
        vista.colorSpace = THREE.SRGBColorSpace;
        basicMaterials.set(
          card,
          new THREE.MeshBasicMaterial({
            name: card.name,
            map: vista,
            fog: false,
            side: THREE.DoubleSide,
            alphaTest: 0.33,
          }),
        );
      } else {
        suppressed.add(card);
        card.visible = false;
      }
    }
    const grass = [...materials].find(
      (m) => m.map?.name === "Ground_M0_Grass_DF",
    );
    for (const m of materials) {
      if (
        grass &&
        !m.map &&
        baseName(m.name) === "Ground_M0_Grass__PlayerSpaceMI_V5_MRA_MI"
      )
        m.map = grass.map;
    }
    const ground = [...materials].find(
      (m) => m.map?.name === "Ground_M0_RadialPatternA_DF",
    );
    for (const m of materials) {
      if (
        ground &&
        !m.map &&
        m.name.startsWith("Ground_M0_BlendGrassRadialPattern_ConcreteCallout")
      )
        m.map = ground.map;
    }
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
    if (
      (mapId === "lotus" || mapId === "abyss") &&
      fogColor[name] &&
      texture?.name === "NoiseDistortion_GS_01_TEX_Grayscale"
    ) {
      const veil = new THREE.MeshBasicMaterial({
        name,
        alphaMap: texture,
        transparent: true,
        opacity: 0.16,
        color: new THREE.Color(...fogColor[name]),
        depthWrite: false,
        forceSinglePass: true,
        side: THREE.DoubleSide,
      });
      // Soften the edges of the otherwise rectangular effect plane.
      veil.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <alphamap_fragment>",
          `#include <alphamap_fragment>
          vec2 edge = smoothstep(vec2(0.0),vec2(0.28),0.5-abs(fract(vAlphaMapUv)-0.5));
          diffuseColor.a *= edge.x * edge.y;`,
        );
      };
      basicMaterials.set(material, veil);
      return [];
    }
    // GeometricLightshafts store opacity in a gradient, not diffuse color.
    if (
      texture &&
      /^GradientVertB_TEX/.test(texture.name) &&
      /^(MI_LS_|MI_BlueKingdom_LightShaft)/.test(name)
    ) {
      basicMaterials.set(
        material,
        new THREE.MeshBasicMaterial({
          name,
          alphaMap: texture,
          color: 0xb6ddff,
          transparent: true,
          opacity: 0.133333,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          forceSinglePass: true,
        }),
      );
      return [];
    }
    // Unreal particle planes have no billboard or additive shader in the GLB.
    // Their grayscale masks otherwise occlude streets as opaque rectangles.
    if (
      (!texture && unavailable.has(name)) ||
      (mapId === "summit" &&
        (name === "M_SpriteStack_PlUM_Energy" ||
          name === "M_Plummet_Sky_SpriteStars")) ||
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
    // Canyon shells use vertex RGB in-game. Only the Lightmass proxy
    // survives in the exported JSON when the mesh has no COLOR_0.
    const canyonShell =
      mapId === "fracture" &&
      !material.vertexColors &&
      /^Shell_3_M0_AsiteCanyon(?:BackWall[A-D]|RockFormationA)_MI$/.test(name) &&
      baseName(texture.name) === name.replace(/_MI$/, "_DF");
    const tint = tints?.[key] ??
      (canyonShell ? [0.246201, 0.090842, 0.05448] : undefined);
    if (
      tint &&
      [material.color.r, material.color.g, material.color.b].every(
        (value) => Math.abs(value - 1) <= 0.0001,
      )
    ) {
      const [red, green, blue] = tint;
      material.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
      if (
        mapId === "fracture" &&
        key === "Sand_M7_WaveyDunesCanyonB_MI|Sand_M6_BeachSandSmooth_DF" &&
        material.roughnessMap
      ) {
        // Approximate the exported minimum-light color on ambient light.
        // Keep the authored base factor and the packed texture correction.
        const compile = material.onBeforeCompile;
        const program = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer) => {
          compile.call(material, shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <lights_fragment_end>",
            "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vec3(1.0, 0.955533, 0.681141);",
          );
        };
        material.customProgramCacheKey = () => program + "-canyon-sand";
        material.roughness *= 1.251872;
        material.needsUpdate = true;
      }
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
    if (mapId === "summit" && /^Vista_M0_Card_0[23]_MI$/.test(name)) {
      basicMaterials.set(
        material,
        new THREE.MeshBasicMaterial({
          name,
          map: texture,
          alphaTest: 0.33,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      return [];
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
        fog: false,
        depthWrite: false,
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
    if (mapId === "fracture" && baseName(material.name) === "M_Canyon_Vent") {
      // The original animated vent fades into the air. A bare noise mask
      // makes the rectangular ends of the exported planes visible.
      material.opacity = 0.18;
      const compile = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + "-vent-fade";
      material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <alphamap_fragment>",
          `#include <alphamap_fragment>
          vec2 fade = smoothstep(vec2(0.0), vec2(0.45), 0.5 - abs(fract(vAlphaMapUv) - 0.5));
          diffuseColor.a *= fade.x * fade.y;`,
        );
      };
    }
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
