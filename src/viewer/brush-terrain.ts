import * as THREE from "three";
import { POV_MOTION, type PovTerrain } from "./pov-controller";

export type TerrainBrush = {
  x: readonly [min: number, max: number];
  z: readonly [min: number, max: number];
  bottom: number;
  top: number | readonly [atMinZ: number, atMaxZ: number];
  color: number;
  role: "ground" | "obstacle" | "wall" | "roof" | "decoration";
};

const playerRadius = 0.31;
const contactTolerance = 0.004;

function topAt(brush: TerrainBrush, z: number) {
  if (typeof brush.top === "number") return brush.top;
  const fraction = THREE.MathUtils.clamp((z - brush.z[0]) / (brush.z[1] - brush.z[0]), 0, 1);
  return THREE.MathUtils.lerp(...brush.top, fraction);
}

function covers(brush: TerrainBrush, x: number, z: number) {
  return x >= brush.x[0] && x <= brush.x[1] && z >= brush.z[0] && z <= brush.z[1];
}

function overlapsPlayer(brush: TerrainBrush, x: number, z: number) {
  // Ground slabs meet at their authored edges. Wall and prop sides have capsule clearance.
  if (brush.role === "ground") return covers(brush, x, z);
  const dx = Math.max(brush.x[0] - x, x - brush.x[1], 0);
  const dz = Math.max(brush.z[0] - z, z - brush.z[1], 0);
  return dx * dx + dz * dz < playerRadius * playerRadius;
}

export function brushPovTerrain(brushes: readonly TerrainBrush[]): PovTerrain {
  const solids = brushes.filter(({ role }) => role !== "decoration");
  const walkable = solids.filter(({ role }) => role === "ground" || role === "obstacle");
  const hitsSolid = (x: number, z: number, y: number, height: number) =>
    solids.some((brush) =>
      y + height > brush.bottom + contactTolerance &&
      y < topAt(brush, z) - contactTolerance &&
      overlapsPlayer(brush, x, z),
    );
  const contacts = (x: number, z: number) => [...new Set(
    // The same footprint that blocks the floor beside a prop can rest on its rim.
    walkable.filter((brush) => overlapsPlayer(brush, x, z)).map((brush) => topAt(brush, z)),
  )].sort((a, b) => a - b);

  return {
    floors: (x, z, crouching) => {
      const height = crouching ? POV_MOTION.crouchingHeight : POV_MOTION.standingHeight;
      return contacts(x, z).filter((y) => !hitsSolid(x, z, y, height));
    },
    contactFloors: contacts,
    hitsSolid,
    hitsWall: hitsSolid,
    ceiling: (x, z, y) => {
      let ceiling = Infinity;
      for (const brush of solids) {
        if (brush.bottom >= y - contactTolerance && overlapsPlayer(brush, x, z)) {
          ceiling = Math.min(ceiling, brush.bottom);
        }
      }
      return ceiling;
    },
  };
}

export function brushMapMesh(brushes: readonly TerrainBrush[]) {
  const group = new THREE.Group();
  const materials = new Map<number, THREE.MeshStandardMaterial>();
  for (const brush of brushes) {
    const [x0, x1] = brush.x;
    const [z0, z1] = brush.z;
    const bottom = brush.bottom;
    const near = topAt(brush, z0);
    const far = topAt(brush, z1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      x0, bottom, z0, x1, bottom, z0, x1, bottom, z1, x0, bottom, z1,
      x0, near, z0, x1, near, z0, x1, far, z1, x0, far, z1,
    ], 3));
    geometry.setIndex([
      0, 1, 2, 0, 2, 3, // Bottom
      4, 7, 6, 4, 6, 5, // Top
      0, 4, 5, 0, 5, 1, // Near
      1, 5, 6, 1, 6, 2, // Right
      2, 6, 7, 2, 7, 3, // Far
      3, 7, 4, 3, 4, 0, // Left
    ]);
    const faces = geometry.toNonIndexed();
    geometry.dispose();
    faces.computeVertexNormals();

    let material = materials.get(brush.color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color: brush.color, roughness: 0.85 });
      materials.set(brush.color, material);
    }
    const mesh = new THREE.Mesh(faces, material);
    mesh.userData.role = brush.role;
    group.add(mesh);
  }
  return group;
}
