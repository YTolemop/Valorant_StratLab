import { afterEach, expect, it, vi } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  useOptimizedMapTextures,
  type TextureDelivery,
} from "../src/viewer/map-textures";

const delivery: TextureDelivery = {
  version: 1,
  images: { "map.png": { uri: "optimized-textures/map.png" } },
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("ships optimized glTF images separately from source-engine textures with original fallbacks", () => {
  const root = resolve("public/maps/ascent");
  const gltf = JSON.parse(
    readFileSync(resolve(root, "ascent-source.gltf"), "utf8"),
  );
  const manifest: TextureDelivery = JSON.parse(
    readFileSync(resolve(root, "gltf-texture-delivery.json"), "utf8"),
  );
  expect(manifest.version).toBe(1);
  let originalBytes = 0,
    optimizedBytes = 0;
  for (const image of gltf.images) {
    const entry = manifest.images[image.uri];
    expect(entry).toBeDefined();
    // The source-engine MRA names can match while their packed channels differ.
    expect(entry.uri.startsWith("optimized-gltf-textures/")).toBe(true);
    originalBytes += statSync(resolve(root, image.uri)).size;
    optimizedBytes += statSync(resolve(root, entry.uri)).size;
  }
  expect(optimizedBytes).toBeLessThan(originalBytes);
});

async function materialFrom(loader: GLTFLoader) {
  let result: THREE.MeshStandardMaterial;
  loader.register((parser) => ({
    name: "ReadMaterial",
    async afterRoot() {
      result = await parser.getDependency("material", 0);
    },
  }));
  await loader.parseAsync(
    JSON.stringify({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [] }],
      materials: [
        {
          name: "NativeMapMaterial",
          doubleSided: true,
          normalTexture: { index: 0, scale: 0.4 },
          pbrMetallicRoughness: {
            baseColorTexture: { index: 0 },
            roughnessFactor: 0.6,
          },
        },
      ],
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{ wrapS: 33071, wrapT: 33648 }],
      images: [{ uri: "map.png" }],
    }),
    "https://map.test/",
  );
  return result!;
}

function fakeImages(failOptimized = false) {
  vi.stubGlobal("self", globalThis);
  return vi
    .spyOn(THREE.TextureLoader.prototype, "load")
    .mockImplementation((url, onLoad, _progress, onError) => {
      const image = new THREE.Texture({
        width: 1,
        height: 1,
      } as HTMLImageElement);
      if (failOptimized && url.includes("optimized-textures/"))
        onError?.(new Error("missing optimized image"));
      else onLoad?.(image);
      return image;
    });
}

it("uses optimized map images and preserves material factors, samplers and shared image caching", async () => {
  const load = fakeImages();
  const material = await materialFrom(
    useOptimizedMapTextures(new GLTFLoader(), delivery),
  );
  expect(load).toHaveBeenCalledOnce();
  expect(load.mock.calls[0][0]).toBe(
    "https://map.test/optimized-textures/map.png",
  );
  expect(material.side).toBe(THREE.DoubleSide);
  expect(material.normalScale.toArray()).toEqual([0.4, 0.4]);
  expect(material.roughness).toBe(0.6);
  expect(material.map?.wrapS).toBe(THREE.ClampToEdgeWrapping);
  expect(material.map?.wrapT).toBe(THREE.MirroredRepeatWrapping);
  expect(material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(material.map?.flipY).toBe(false);
});

it("falls back to the original image when an optimized image fails", async () => {
  const load = fakeImages(true);
  const material = await materialFrom(
    useOptimizedMapTextures(new GLTFLoader(), delivery),
  );
  expect(load.mock.calls.map((call) => call[0])).toEqual([
    "https://map.test/optimized-textures/map.png",
    "https://map.test/map.png",
  ]);
  expect(material.map).toBeTruthy();
  expect((material.map as THREE.Texture<HTMLImageElement>).image.width).toBe(1);
});

it("retains original glTF loading when an image has no optimized copy", async () => {
  const load = fakeImages();
  const material = await materialFrom(
    useOptimizedMapTextures(new GLTFLoader(), { version: 1, images: {} }),
  );
  expect(load).toHaveBeenCalledOnce();
  expect(load.mock.calls[0][0]).toBe("https://map.test/map.png");
  expect(material.map).toBeTruthy();
});
