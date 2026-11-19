import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import agentModels from "../agent-models.json";
import abilityModels from "../ability-models.json";
import { abilityDefinition } from "../abilities";
import { coneAngle } from "../ability-geometry";
import type { Ability } from "../domain";
const cache = new Map<string, Promise<THREE.Group>>(),
  loader = new GLTFLoader();
export const nativeAgents = agentModels as Record<string, { url: string }>;
export const nativeAbilities = abilityModels as Record<string, { url: string }>;
export async function nativeModel(url: string, color?: string) {
  if (!cache.has(url))
    cache.set(
      url,
      loader
        .loadAsync(url)
        .then((g) => g.scene)
        .catch((e) => {
          cache.delete(url);
          throw e;
        }),
    );
  const instance = clone(await cache.get(url)!);
  const reconstructed = Object.values(abilityModels).some(
    (a) => a.url === url && a.materialStatus === "reconstructed",
  );
  instance.traverse((o: any) => {
    if (o.isMesh) {
      o.userData.sharedAsset = true;
      if (reconstructed) {
        o.material = new THREE.MeshStandardMaterial({
          color: color ?? "#7e9c7d",
          emissive: color ?? "#7e9c7d",
          emissiveIntensity: 0.15,
          roughness: 0.55,
          side: THREE.DoubleSide,
        });
        o.userData.ownedMaterial = true;
      }
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        m.side = THREE.DoubleSide;
    }
  });
  return instance;
}
export function disposeVisual(root: THREE.Object3D) {
  root.traverse((o: any) => {
    if (o.userData.ownedPortrait) o.material?.map?.dispose();
    if (o.userData.sharedAsset) {
      if (o.userData.ownedMaterial) o.material.dispose();
      return;
    }
    o.geometry?.dispose();
    for (const m of o.material
      ? Array.isArray(o.material)
        ? o.material
        : [o.material]
      : [])
      m.dispose();
  });
}
let noise: THREE.Texture | undefined;
export function prepareFx(dirty: () => void) {
  if (!noise) {
    noise = new THREE.TextureLoader().load("/models/fx/noise.png", dirty);
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  }
  return noise;
}
export function smokeVolume(
  agentKey: string,
  radius: number,
  texture: THREE.Texture,
) {
  const d = abilityDefinition(
    agentKey,
    agentKey === "Jett"
      ? "Grenade"
      : agentKey === "Viper" || agentKey === "Cypher"
        ? "Ability1"
        : "Ability2",
  );
  const color = new THREE.Color(
    (
      {
        Omen: "#44345f",
        Brimstone: "#8c7b69",
        Jett: "#b9d2df",
        Viper: "#558c20",
        Clove: "#765989",
        Astra: "#584080",
        Harbor: "#236875",
      } as Record<string, string>
    )[agentKey] ??
      d?.color ??
      "#9789c2",
  );
  const material = new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: color },
      noiseMap: { value: texture },
      style: {
        value:
          agentKey === "Brimstone"
            ? 1
            : agentKey === "Jett"
              ? 2
              : agentKey === "Viper"
                ? 3
                : agentKey === "Harbor"
                  ? 4
                  : 0,
      },
    },
    vertexShader: `varying vec3 localP;varying vec3 worldP;varying vec3 worldN;void main(){localP=position;vec4 p=modelMatrix*vec4(position,1.);worldP=p.xyz;worldN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform vec3 baseColor;uniform sampler2D noiseMap;uniform float style;varying vec3 localP;varying vec3 worldP;varying vec3 worldN;void main(){vec3 p=normalize(localP);float n=texture2D(noiseMap,p.xz*1.6+p.y*.35).r;float fine=texture2D(noiseMap,p.xy*4.0+n*.25).g;float swirl=sin(p.y*20.+n*12.+atan(p.z,p.x)*2.)*.5+.5;float shade=.35+.4*n+.15*fine;shade+=pow(max(0.,dot(worldN,normalize(vec3(-.3,.8,.3)))),2.)*.22;vec3 c=baseColor*shade;if(style<.5)c=mix(c,baseColor*1.2,pow(swirl,7.)*.2);if(style>2.5&&style<3.5)c+=vec3(.03,.14,.0)*swirl;if(style>3.5)c=mix(c,vec3(.15,.65,.72),pow(swirl,4.)*.35);gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>}`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 32),
    material,
  );
  // Smoke center rests on its supporting surface (not a fixed offset above the floor).
  mesh.position.y = 0;
  return mesh;
}
export function abilityVisual(o: Ability, texture: THREE.Texture) {
  const d = abilityDefinition(o.agentKey, o.slot)!,
    group = new THREE.Group(),
    color = new THREE.Color(d.color);
  if (d.shape === "smoke") {
    if (o.agentKey === "Cypher") {
      const cage = new THREE.Mesh(
        new THREE.CylinderGeometry(o.radius, o.radius, 3.5, 48, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.52,
          side: THREE.DoubleSide,
        }),
      );
      cage.position.y = 1.75;
      group.add(cage);
    } else group.add(smokeVolume(o.agentKey, o.radius, texture));
  } else if (
    d.shape === "wall" &&
    ["rectangle", "cone", "cross"].includes(d.style)
  ) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
    });
    if (d.style === "cone") {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      for (let i = 0; i <= 24; i++) {
        const spread = coneAngle(o.length, o.width);
        const angle = ((-spread / 2 + (i * spread) / 24) * Math.PI) / 180;
        shape.lineTo(Math.sin(angle) * o.length, Math.cos(angle) * o.length);
      }
      shape.closePath();
      const fan = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
      fan.rotation.x = -Math.PI / 2;
      fan.position.y = 0.06;
      group.add(fan);
    } else if (d.style === "cross") {
      for (const angle of [-Math.PI / 4, Math.PI / 4]) {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.2, o.length * Math.SQRT2),
          mat.clone(),
        );
        bar.rotation.y = angle;
        bar.position.y = 0.1;
        group.add(bar);
      }
      mat.dispose();
    } else {
      const zone = new THREE.Mesh(
        new THREE.PlaneGeometry(o.width, o.length),
        mat,
      );
      zone.rotation.x = -Math.PI / 2;
      zone.position.set(0, 0.06, d.forward ? -o.length / 2 : 0);
      group.add(zone);
    }
  } else if (d.shape === "wall") {
    const ice = o.agentKey === "Sage",
      h = ice ? 2.5 : 3;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: ice ? 0.2 : 0.8,
      transparent: !ice,
      opacity: ice ? 1 : 0.5,
      side: THREE.DoubleSide,
    });
    if (ice) {
      const count = 4;
      for (let i = 0; i < count; i++) {
        const block = new THREE.Mesh(
          new THREE.BoxGeometry(o.width, h, o.length / count - 0.04),
          mat.clone(),
        );
        block.position.set(
          0,
          h / 2,
          ((i - (count - 1) / 2) * o.length) / count,
        );
        group.add(block);
      }
    } else if (d.style === "double-line") {
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, h, o.length),
          mat.clone(),
        );
        wall.position.set(
          (side * o.width) / 2,
          h / 2,
          d.forward ? -o.length / 2 : 0,
        );
        group.add(wall);
      }
      mat.dispose();
    } else {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(o.width, h, o.length),
        mat,
      );
      wall.position.set(0, h / 2, d.forward ? -o.length / 2 : 0);
      group.add(wall);
    }
  } else if (d.shape === "area") {
    const disk = new THREE.Mesh(
      new THREE.CircleGeometry(o.radius, 48),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
      }),
    );
    disk.rotation.x = -Math.PI / 2;
    disk.position.y = 0.05;
    group.add(disk);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(o.radius - 0.035, o.radius + 0.035, 64),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.07;
    group.add(ring);
    if (o.slot === "Ultimate") {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(o.radius, o.radius, 8, 48, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.15,
          side: THREE.DoubleSide,
        }),
      );
      pillar.position.y = 4;
      group.add(pillar);
    }
  }
  if (
    !nativeAbilities[o.agentKey + ":" + o.slot] &&
    !["smoke", "area", "wall"].includes(d.shape)
  ) {
    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.2,
        roughness: 0.5,
      }),
    );
    marker.position.y = 0.25;
    group.add(marker);
  }
  return group;
}
