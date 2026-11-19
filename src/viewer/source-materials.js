// Adapted from https://github.com/Shreshth1x/ValorantBrowser
import { loadTextureBatch } from "./asset-loading.js";

/** Load original texture pixels while geometry loads independently. */
export async function prepareSourceMaterials(
  THREE,
  metadataUrl,
  {
    onProgress = () => {},
    onTexture = () => {},
    anisotropy = 4,
    signal,
    materialNames,
    concurrency = 16,
  } = {},
) {
  const modelBase = new URL(
    ".",
    new URL(metadataUrl, globalThis.location?.href),
  );
  const [manifest, delivery] = await Promise.all([
    fetch(metadataUrl, { signal }).then(async (response) => {
      if (!response.ok)
        throw new Error(`Source material manifest failed: ${response.status}`);
      return response.json();
    }),
    fetch(new URL("texture-delivery.json", modelBase).href, { signal }).then(
      async (response) => {
        // Older static exports contain only the original PNGs.
        if (response.status === 404) return null;
        if (!response.ok)
          throw new Error(
            `Texture delivery manifest failed: ${response.status}`,
          );
        const data = await response.json();
        if (
          data?.version !== 1 ||
          !data.images ||
          typeof data.images !== "object" ||
          Array.isArray(data.images)
        )
          throw new Error("Texture delivery manifest is invalid.");
        return data;
      },
    ),
  ]);
  const selected = materialNames
    ? new Set([...materialNames].map((n) => n.replace(/\.\d+$/, "")))
    : null;
  const names = new Set();
  // The manifest includes unused image entries. Request only active texture slots.
  for (const [name, data] of Object.entries(manifest.materials)) {
    if (selected && !selected.has(name)) continue;
    const template = manifest.templates[data.group];
    for (const input of Object.keys(template.texture_slots)) {
      if (data.images[input]) names.add(data.images[input]);
    }
  }
  const loader = new THREE.TextureLoader();
  const useOriginal = new Set();
  const textures = await loadTextureBatch(
    names,
    async (name) => {
      const info = manifest.images[name];
      const originalUrl = new URL(info.uri, modelBase).href,
        override = delivery?.images[name];
      if (override && (typeof override.uri !== "string" || !override.uri))
        throw new Error(`Texture delivery entry "${name}" is invalid.`);
      const deliveryUrl = override
        ? new URL(override.uri, modelBase).href
        : originalUrl;
      let texture;
      if (deliveryUrl !== originalUrl && !useOriginal.has(name)) {
        try {
          texture = await loader.loadAsync(deliveryUrl);
        } catch (cause) {
          if (signal?.aborted) throw cause;
          // Retry PNG within the same queue slot; do not retry an unsupported format.
          useOriginal.add(name);
          texture = await loader.loadAsync(originalUrl);
        }
      } else {
        texture = await loader.loadAsync(originalUrl);
      }
      try {
        texture.flipY = false;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace =
          info.colorspace === "sRGB"
            ? THREE.SRGBColorSpace
            : THREE.NoColorSpace;
        texture.anisotropy = anisotropy;
        // Optional synchronous GPU upload overlaps downloads. Cancelled images
        // skip the renderer; the batch releases them when this callback returns.
        if (!signal?.aborted) onTexture(texture);
        return texture;
      } catch (cause) {
        // The batch does not own this texture until we return it successfully.
        texture.dispose();
        throw cause;
      }
    },
    { signal, onProgress, concurrency },
  );
  let disposed = false,
    installedScene,
    stats,
    white,
    flat;
  const depthMaterials = [];
  const abortError = () =>
    signal?.reason ?? new DOMException("Loading cancelled", "AbortError");
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener("abort", dispose);
    for (const texture of new Set([...textures.values(), white, flat]))
      texture?.dispose();
    for (const depth of depthMaterials) depth.dispose();
  }
  function install(scene) {
    if (signal?.aborted) throw abortError();
    if (disposed)
      throw new Error("Prepared source materials have been disposed.");
    if (installedScene) {
      if (installedScene === scene) return stats;
      throw new Error(
        "Prepared source materials are already installed on another scene.",
      );
    }
    const oldTextures = new Set();
    try {
      const materials = new Map();
      scene.traverse((object) => {
        if (!object.isMesh) return;
        for (const material of Array.isArray(object.material)
          ? object.material
          : [object.material]) {
          const data = manifest.materials[material.name.replace(/\.\d+$/, "")];
          if (!data) continue;
          if (selected && !selected.has(material.name.replace(/\.\d+$/, "")))
            throw new Error(
              `Source material "${material.name}" was not prepared.`,
            );
          materials.set(material, data);
        }
      });
      white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      white.needsUpdate = true;
      flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
      flat.needsUpdate = true;
      for (const [material, data] of materials) {
        const template = manifest.templates[data.group],
          uniforms = {};
        template.inputs.forEach((input, index) => {
          if (input === "VERTEX COLOR" || input === "VERTEX ALPHA") return;
          let value = data.params[input] ?? 0;
          if (!Array.isArray(value)) value = [value, value, value, value];
          if (value.length === 3) value = [...value, 1];
          uniforms[`ascentU${index}`] = { value: new THREE.Vector4(...value) };
          if (Object.hasOwn(template.texture_slots, input)) {
            const texture = textures.get(data.images[input]);
            uniforms[`ascentTex${index}`] = { value: texture || white };
            uniforms[`ascentHas${index}`] = { value: texture ? 1 : 0 };
          }
        });
        for (const property of [
          "map",
          "normalMap",
          "roughnessMap",
          "metalnessMap",
          "aoMap",
          "emissiveMap",
          "alphaMap",
        ]) {
          if (material[property]) oldTextures.add(material[property]);
          material[property] = null;
        }
        material.map = white;
        material.normalMap = flat;
        material.normalMapType = THREE.TangentSpaceNormalMap;
        material.color.setRGB(1, 1, 1);
        material.vertexColors = true;
        material.roughness = 1;
        material.metalness = 1;
        const mode = data.params.BLENDMODE ?? 2;
        material.transparent = mode === 0;
        material.alphaTest = mode === 1 ? 0.35 : 0;
        material.depthWrite = mode !== 0;
        material.side = data.params.TWOSIDED
          ? THREE.DoubleSide
          : THREE.FrontSide;
        const skyCard = /^Vista_.*(Cloud|Horizon)/.test(material.name);
        if (skyCard) {
          material.transparent = true;
          material.depthWrite = false;
          material.alphaTest = 0.008;
        }
        material.customProgramCacheKey = () =>
          `ascent-source-v4-${data.group}-${skyCard ? "sky" : "surface"}`;
        material.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, uniforms);
          shader.vertexShader = shader.vertexShader
            .replace(
              "#include <common>",
              "#include <common>\nvarying vec2 vAscentUv;\nvarying vec4 vAscentColor;",
            )
            .replace(
              "#include <uv_vertex>",
              `#include <uv_vertex>
vAscentUv = uv;
vAscentColor = vec4(1.0);
#ifdef USE_COLOR_ALPHA
vAscentColor = color;
#elif defined(USE_COLOR)
vAscentColor = vec4(color,1.0);
#endif`,
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              "#include <common>",
              "#include <common>\nvarying vec2 vAscentUv;\nvarying vec4 vAscentColor;\n" +
                template.uniforms,
            )
            .replace(
              "#include <map_fragment>",
              `vec3 ascentBase; float ascentAlpha; float ascentRough; float ascentMetal; vec3 ascentEmission; vec3 ascentNormal; float ascentSpec; float ascentIor;
${template.body}
diffuseColor.rgb = ascentBase;
diffuseColor.a = ascentAlpha;`,
            )
            .replace("#include <color_fragment>", "")
            .replace("#include <alphamap_fragment>", "")
            .replace(
              "#include <roughnessmap_fragment>",
              "float roughnessFactor = ascentRough;",
            )
            .replace(
              "#include <metalnessmap_fragment>",
              "float metalnessFactor = ascentMetal;",
            )
            .replace(
              "#include <emissivemap_fragment>",
              "totalEmissiveRadiance = ascentEmission;",
            )
            .replace(
              "#include <lights_physical_fragment>",
              `#include <lights_physical_fragment>
float ascentF0 = pow((ascentIor-1.0)/(ascentIor+1.0),2.0) * ascentSpec * 2.0;
material.specularColor = mix(vec3(ascentF0),diffuseColor.rgb,metalnessFactor);`,
            )
            .replace(
              "#include <normal_fragment_maps>",
              `#ifdef USE_NORMALMAP_TANGENTSPACE
vec3 mapN = ascentNormal * 2.0 - 1.0;
mapN.xy *= normalScale;
normal = normalize(tbn * mapN);
#endif`,
            );
        };
        if (data.minimumLight > 0) {
          const baseCompile = material.onBeforeCompile;
          material.onBeforeCompile = (shader) => {
            baseCompile(shader);
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              "outgoingLight = max(outgoingLight, diffuseColor.rgb * " +
                Number(data.minimumLight).toFixed(5) +
                ");\n#include <opaque_fragment>",
            );
          };
          const baseKey = material.customProgramCacheKey;
          material.customProgramCacheKey = () =>
            baseKey() + "-min-" + data.minimumLight;
        }
        if (data.group.includes("Unlit") || skyCard) {
          const compile = material.onBeforeCompile;
          material.onBeforeCompile = (shader) => {
            compile(shader);
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <opaque_fragment>",
              "outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>",
            );
          };
          material.fog = false;
        }
        if (material.alphaTest > 0 && !skyCard) {
          const depth = new THREE.MeshDepthMaterial({
            depthPacking: THREE.RGBADepthPacking,
            alphaTest: material.alphaTest,
            side: material.side,
            map: white,
          });
          depth.vertexColors = true;
          depth.customProgramCacheKey = () => `ascent-depth-v1-${data.group}`;
          depth.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
              .replace(
                "#include <common>",
                "#include <common>\nvarying vec2 vAscentUv;\nvarying vec4 vAscentColor;",
              )
              .replace(
                "#include <uv_vertex>",
                `#include <uv_vertex>
vAscentUv=uv;vAscentColor=vec4(1.0);
#ifdef USE_COLOR_ALPHA
vAscentColor=color;
#elif defined(USE_COLOR)
vAscentColor=vec4(color,1.0);
#endif`,
              );
            shader.fragmentShader = shader.fragmentShader
              .replace(
                "#include <common>",
                "#include <common>\nvarying vec2 vAscentUv;\nvarying vec4 vAscentColor;\n" +
                  template.uniforms,
              )
              .replace(
                "#include <map_fragment>",
                `vec3 ascentBase; float ascentAlpha; float ascentRough; float ascentMetal; vec3 ascentEmission; vec3 ascentNormal; float ascentSpec; float ascentIor;
${template.body}
diffuseColor.a=ascentAlpha;`,
              )
              .replace("#include <alphamap_fragment>", "");
          };
          material.userData.ascentDepthMaterial = depth;
          depthMaterials.push(depth);
        }
        material.needsUpdate = true;
      }
      installedScene = scene;
      stats = {
        materials: materials.size,
        textures: textures.size,
        templates: Object.keys(manifest.templates).length,
        dispose,
      };
      return stats;
    } catch (error) {
      dispose();
      throw error;
    } finally {
      // Cleared glTF maps must also be released if installation fails midway.
      for (const texture of oldTextures) texture.dispose();
    }
  }
  signal?.addEventListener("abort", dispose, { once: true });
  if (signal?.aborted) {
    dispose();
    throw abortError();
  }
  return { install, dispose };
}

/** Compatibility helper for callers that already have their glTF scene. */
export async function installSourceMaterials(
  THREE,
  scene,
  metadataUrl,
  options = {},
) {
  const materialNames = new Set();
  scene.traverse((object) => {
    if (!object.isMesh) return;
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material])
      materialNames.add(material.name);
  });
  const prepared = await prepareSourceMaterials(THREE, metadataUrl, {
    ...options,
    materialNames,
  });
  try {
    return prepared.install(scene);
  } catch (error) {
    prepared.dispose();
    throw error;
  }
}
