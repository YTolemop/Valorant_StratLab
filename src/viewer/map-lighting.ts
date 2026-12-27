import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import areaLights from "./map-area-lights.json";
import authoredLighting from "./map-lighting.json";

const lighting: Record<
  string,
  {
    actor: string;
    direction: number[];
    color: number[];
    sourceIntensity: number;
  }[]
> = authoredLighting;
const authoredAreas: Record<string, typeof areaLights.bind> = areaLights;
const sourceUp = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
);
let areaLightTablesLoaded = false;

export function installMapLighting(scene: THREE.Scene, mapId: string) {
  if (mapId === "summit") scene.fog = new THREE.Fog(0xb4cce2, 115, 2400);
  scene.add(new THREE.HemisphereLight(0xdcefff, 0x8b8f80, 3.2));
  // Preserve authored ratios while keeping the site's existing exposure scale.
  const scale = 2.8 / authoredLighting.ascent[0].sourceIntensity;
  for (const source of lighting[mapId] ?? authoredLighting.ascent) {
    const sun = new THREE.DirectionalLight(
      0xffffff,
      source.sourceIntensity * scale,
    );
    const [red, green, blue] = source.color;
    sun.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
    sun.position.fromArray(source.direction);
    sun.name = source.actor;
    scene.add(sun);
  }
  const areas = authoredAreas[mapId];
  if (!areas?.length) return;
  if (!areaLightTablesLoaded) {
    RectAreaLightUniformsLib.init();
    areaLightTablesLoaded = true;
  }
  for (const source of areas) {
    const area = new THREE.RectAreaLight(
      0xffffff,
      source.sourceIntensity * scale,
      source.width,
      source.height,
    );
    const [red, green, blue] = source.color;
    const [w, x, y, z] = source.orientation;
    area.color.setRGB(red, green, blue, THREE.LinearSRGBColorSpace);
    area.position.fromArray(source.position);
    area.quaternion.set(x, y, z, w).normalize().premultiply(sourceUp);
    area.name = source.name;
    scene.add(area);
  }
}
