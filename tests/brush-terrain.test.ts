import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { headingToYaw } from "../src/board-coordinates";
import { brushMapMesh, brushPovTerrain } from "../src/viewer/brush-terrain";
import { advancePovMotion, startPovMotion } from "../src/viewer/pov-controller";
import { yard } from "../tools/geometry-preview/yard";

const terrain = brushPovTerrain(yard);
const drive = { forward: 1, right: 0, walk: false, crouch: false, jump: false };

function run(
  player: ReturnType<typeof startPovMotion>,
  heading: number,
  ticks: number,
  options: { jumpAt?: number; forward?: number; walk?: boolean } = {},
) {
  let minY = player.feet.y;
  let maxY = player.feet.y;
  for (let tick = 0; tick < ticks; tick++) {
    advancePovMotion(player, {
      ...drive,
      forward: options.forward ?? 1,
      walk: options.walk ?? false,
      jump: tick === options.jumpAt,
    }, headingToYaw(heading), terrain);
    minY = Math.min(minY, player.feet.y);
    maxY = Math.max(maxY, player.feet.y);
  }
  return { minY, maxY };
}

describe("authored solid terrain", () => {
  it("gives the POV and the rendered meshes the same ground and ramp heights", () => {
    const mesh = brushMapMesh(yard);
    mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    expect(mesh.children).toHaveLength(yard.length);

    // Ten by ten footprint intervals. Raycasts are independent of the controller's support query.
    for (let column = 0; column <= 10; column++) {
      const x = (column - 5) * 0.62;
      for (let row = 0; row <= 10; row++) {
        const z = 2 + (row - 5) * 0.62;
        ray.set(new THREE.Vector3(x, 10, z), down);
        expect(ray.intersectObject(mesh)[0]?.point.y).toBeCloseTo(Math.max(...terrain.floors(x, z)), 5);
      }
    }
  });

  it("crosses both floor halves and the full ramp straight and diagonally in both directions", () => {
    for (const x of [-2.75, -1.5, 0, 1.5, 2.75]) {
      const player = startPovMotion({ x, y: 0, z: -6 });
      expect(run(player, 90, 220).minY).toBe(0);
      expect(player.feet.z).toBeGreaterThan(5);
      expect(player.feet.y).toBe(1.25);
      expect(player.grounded).toBe(true);

      expect(run(player, 270, 260).minY).toBe(0);
      expect(player.feet.z).toBeLessThan(-6);
      expect(player.feet.y).toBe(0);
      expect(player.grounded).toBe(true);
    }
    for (const sign of [-1, 1]) {
      const player = startPovMotion({ x: sign * 2.5, y: 0, z: -5.5 });
      expect(run(player, 90 + sign * 22, 210).minY).toBe(0);
      expect(player.feet.y).toBe(1.25);
      expect(run(player, 270 + sign * 22, 240).minY).toBe(0);
      expect(player.feet.z).toBeLessThan(-5);
      expect(player.feet.y).toBe(0);
    }
    const seam = startPovMotion({ x: -2.5, y: 0, z: -8 });
    expect(run(seam, 0, 150, { jumpAt: 40 }).minY).toBe(0);
    expect(seam.feet.x).toBeGreaterThan(2);
    expect(seam.feet.y).toBe(0);
  });

  it("lands on the intended floor after jumping from the ramp, platform, and box", () => {
    const rampStart = startPovMotion({ x: 0, y: 0, z: -4.25 });
    const rampJump = run(rampStart, 90, 180, { jumpAt: 0 });
    expect(rampJump.minY).toBe(0);
    expect(rampStart.feet.y).toBe(1.25);
    expect(rampStart.grounded).toBe(true);

    const platform = startPovMotion({ x: 0, y: 1.25, z: 6 });
    const platformJump = run(platform, 90, 150, { jumpAt: 30 });
    expect(platformJump.maxY).toBeGreaterThan(1.8);
    expect(platformJump.minY).toBe(0);
    expect(platform.feet.z).toBeGreaterThan(10);
    expect(platform.feet.y).toBe(0);
    expect(platform.grounded).toBe(true);

    expect(terrain.floors(4.9, -1.5)).toEqual([0.5]);
    expect(terrain.floors(-5, 3)).toEqual([1.05]);
    const box = startPovMotion({ x: 4.9, y: 0.5, z: -1.5 });
    const boxJump = run(box, 270, 190, { jumpAt: 0 });
    expect(boxJump.maxY).toBeGreaterThan(1);
    expect(boxJump.minY).toBe(0);
    expect(box.feet.z).toBeLessThan(-7);
    expect(box.feet.y).toBe(0);
    expect(box.grounded).toBe(true);
  });

  it("resolves the low box rim and the ground below through repeated jumps, stops, and walk-offs", () => {
    const starts = [
      { x: 5.78, z: -1.45, heading: 0 },
      { x: 4.02, z: -1.45, heading: 180 },
      { x: 4.9, z: -0.52, heading: 90 },
      { x: 4.9, z: -2.38, heading: 270 },
      { x: 5.78, z: -0.52, heading: 45 },
      { x: 4.02, z: -0.52, heading: 135 },
      { x: 4.02, z: -2.38, heading: 225 },
      { x: 5.78, z: -2.38, heading: 315 },
    ];
    for (const { x, z, heading } of starts) {
      const box = startPovMotion({ x, y: 0.5, z });
      run(box, heading, 12, { walk: true });
      expect(run(box, heading, 110, { forward: 0 }).minY).toBe(0.5);
      expect(box.grounded).toBe(true);
      expect(box.feet.y).toBe(0.5);

      for (let jump = 0; jump < 3; jump++) {
        const height = run(box, heading, 100, { forward: 0, jumpAt: 0 });
        expect(height.maxY).toBeGreaterThan(1);
        expect(height.minY).toBe(0.5);
        expect(box.grounded).toBe(true);
      }

      expect(run(box, heading, 20, { walk: true }).minY).toBeGreaterThan(0);
      expect(run(box, heading, 135, { forward: 0 }).minY).toBe(0);
      expect(box.grounded).toBe(true);
      expect(box.feet.y).toBe(0);
    }
  });

  it("keeps decorations passable, blocks walls, and excludes the roof as a standing surface", () => {
    const decor = startPovMotion({ x: -6.5, y: 0, z: -7.5 });
    expect(run(decor, 90, 100).minY).toBe(0);
    expect(decor.feet.z).toBeGreaterThan(-4);

    const wall = startPovMotion({ x: 6.5, y: 0, z: -7.5 });
    run(wall, 0, 200);
    expect(wall.feet.x).toBeGreaterThan(8.2);
    expect(wall.feet.x).toBeLessThanOrEqual(8.3);
    expect(wall.grounded).toBe(true);

    expect(terrain.floors(6, 6)).toEqual([0]);
    const underRoof = startPovMotion({ x: 6, y: 0, z: 6 });
    expect(run(underRoof, 90, 110, { jumpAt: 0, forward: 0 }).maxY).toBeLessThan(0.31);
    expect(underRoof.feet.y).toBe(0);
    expect(underRoof.grounded).toBe(true);
  });
});
