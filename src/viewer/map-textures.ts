import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export type TextureDelivery = {
  version: 1;
  images: Record<string, { uri: string }>;
};

// Retain glTF's material factors, texture transforms, samplers and image cache.
// Only replace requests when the delivery manifest has an optimized copy.
export function useOptimizedMapTextures(
  loader: GLTFLoader,
  delivery: TextureDelivery | null,
) {
  if (!delivery) return loader;
  loader.register((parser) => {
    class FallbackTextureLoader extends THREE.TextureLoader {
      override load(
        url: string,
        onLoad?: (texture: THREE.Texture<HTMLImageElement>) => void,
        onProgress?: (event: ProgressEvent) => void,
        onError?: (error: unknown) => void,
      ) {
        const source = parser.json.images.find(
          (image: { uri?: string }) =>
            image.uri &&
            THREE.LoaderUtils.resolveURL(image.uri, parser.options.path) ===
              url,
        );
        const optimized = source && delivery?.images[source.uri]?.uri;
        if (!optimized) return super.load(url, onLoad, onProgress, onError);
        return super.load(
          THREE.LoaderUtils.resolveURL(optimized, parser.options.path),
          onLoad,
          onProgress,
          () => {
            super.load(url, onLoad, onProgress, onError);
          },
        );
      }
    }
    const textures = new FallbackTextureLoader(
      parser.options.manager,
    ).setCrossOrigin(parser.options.crossOrigin);
    return {
      name: "AscentOptimizedMapTextures",
      loadTexture(index: number) {
        const source = parser.json.textures[index].source;
        const uri = parser.json.images[source]?.uri;
        if (!uri || !delivery.images[uri]?.uri) return null;
        return parser.loadTextureImage(index, source, textures);
      },
    };
  });
  return loader;
}
