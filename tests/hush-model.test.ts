import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import models from "../src/agent-models.json";

it("loads Hush's own textured mesh without simulation helpers or UE mask colors", () => {
  const bytes = readFileSync("public" + models.Hush.url);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  expect(models.Hush.height).toBeGreaterThan(1.7);
  expect(models.Hush.height).toBeLessThan(2.3);
  expect(models.Hush.source).toContain("Paprika");
  expect(gltf.materials.map((m: any) => m.name).sort()).toEqual(
    ["Body", "Hair", "Beads", "Grenade", "Liquid"].sort(),
  );
  for (const material of gltf.materials.filter((m: any) => m.name !== "Liquid")) {
    expect(material.pbrMetallicRoughness.baseColorTexture).toBeDefined();
  }
  for (const name of ["Body", "Hair"]) {
    expect(gltf.materials.find((m: any) => m.name === name).normalTexture).toBeDefined();
  }
  for (const image of gltf.images) {
    expect(image.uri).toBeUndefined();
    expect(gltf.bufferViews[image.bufferView].byteLength).toBeGreaterThan(100);
  }
  let triangles = 0;
  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    expect(primitive.attributes.NORMAL).toBeDefined();
    expect(primitive.attributes.TEXCOORD_0).toBeDefined();
    expect(primitive.attributes.COLOR_0).toBeUndefined();
    triangles += gltf.accessors[primitive.indices].count / 3;
  }
  expect(triangles).toBe(26332);
});
