import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { headingToYaw, toMap, toWorld } from "../src/domain";
import { ASCENT, MAPS } from "../src/maps";
import { agentFloors, getPlacement, registerPlacement } from "../src/placement";
import { registerVision } from "../src/vision";
import {
  advancePovMotion,
  mapPovTerrain,
  POV_MOTION,
  startPovMotion,
  type Feet,
} from "../src/viewer/pov-movement";
import ascentCallouts from "../src/ascent-callouts.json";
import labelPositions from "../src/map-label-positions.json";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const headings = [0, 45, 90, 135, 180, 225, 270, 315];
const input = { forward: 1, right: 0, walk: false, crouch: false, jump: false };
const labels: Record<string, Record<string, number[]>> = labelPositions;
for (const map of MAPS) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(map.id))
    continue;
  if (map.id !== ASCENT.id) {
    registerPlacement(map.id, read(`public/maps/${map.id}/placement.json`));
    registerVision(map.id, read(`public/maps/${map.id}/vision.json`));
  }
  const clearancePath = `public/maps/${map.id}/pov-clearance.json`;
  const clearance = existsSync(clearancePath) ? read(clearancePath) : undefined;
  assert(!clearance || clearance.revision === map.revision, map.id);
  const terrain = mapPovTerrain(map.id, clearance);
  const { cells, width, x0, z0, step } = getPlacement(map.id)!;
  const columns = Object.entries(cells);
  let standingLayers = 0;
  let validMapLayers = 0;
  let isolatedLayers = 0;
  let stepReplays = 0;
  let blockedStepReplays = 0;
  const causes: Record<string, number> = {};
  const unexplained: unknown[] = [];
  const blockedExamples: { start: Feet; heading: number; end: Feet }[] = [];
  const ticksPerCell = Math.ceil(
    step / (POV_MOTION.tick * POV_MOTION.runSpeed),
  );
  for (const [id, heights] of columns) {
    const index = Number(id);
    const x = x0 + (index % width) * step;
    const z = z0 + Math.floor(index / width) * step;
    const { u, v } = toMap(x, z, map.id);
    const projected = toWorld(u, v, map.id);
    assert(Math.hypot(x - projected.x, z - projected.z) < 1e-6, map.id);
    const neighbors = [index - 1, index + 1, index - width, index + width];
    for (const height of heights) {
      standingLayers++;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) validMapLayers++;
      let connected = false;
      for (const [neighbor, key] of neighbors.entries()) {
        if (neighbor === 0 && index % width === 0) continue;
        if (neighbor === 1 && index % width === width - 1) continue;
        if (
          !cells[key]?.some(
            (y) => Math.abs(y - height) <= POV_MOTION.stepHeight * 100,
          )
        )
          continue;
        connected = true;
        const start = { x, y: height / 100, z };
        const state = startPovMotion(start);
        const heading = [180, 0, 270, 90][neighbor];
        const yaw = headingToYaw(heading);
        state.vx = Math.cos((heading * Math.PI) / 180) * POV_MOTION.runSpeed;
        state.vz = Math.sin((heading * Math.PI) / 180) * POV_MOTION.runSpeed;
        for (let tick = 0; tick < ticksPerCell; tick++) {
          advancePovMotion(state, input, yaw, terrain);
        }
        const endpoint = toMap(state.feet.x, state.feet.z, map.id);
        assert(
          endpoint.u >= 0 &&
            endpoint.u <= 1 &&
            endpoint.v >= 0 &&
            endpoint.v <= 1,
          map.id,
        );
        stepReplays++;
        if (Math.hypot(state.feet.x - x, state.feet.z - z) < step - 1e-6) {
          blockedStepReplays++;
          const pts = Array.from({ length: 33 }, (_, i) => [
            x + (Math.cos((heading * Math.PI) / 180) * step * i) / 32,
            z + (Math.sin((heading * Math.PI) / 180) * step * i) / 32,
          ]);
          let cause = pts.some(([a, b]) =>
            terrain.hitsSolid?.(a, b, start.y, POV_MOTION.standingHeight),
          )
            ? "solid"
            : pts.some(
                  ([a, b]) =>
                    !terrain
                      .floors(a, b)
                      .some(
                        (h) =>
                          Math.abs(h - start.y) <= POV_MOTION.stepHeight + 1e-6,
                      ),
                )
              ? "excludedLayer"
              : pts.some(([a, b]) =>
                    terrain.hitsWall(a, b, start.y, POV_MOTION.standingHeight),
                  )
                ? "wall"
                : pts.some(
                      ([a, b]) =>
                        (terrain.ceiling?.(a, b, start.y) ?? Infinity) <
                        start.y + POV_MOTION.standingHeight - 0.015,
                    )
                  ? "ceiling"
                  : pts.some(([a, b]) =>
                        terrain
                          .contactFloors?.(a, b)
                          .some(
                            (h) =>
                              h > start.y + 0.02 &&
                              h <= start.y + POV_MOTION.stepHeight,
                          ),
                      )
                    ? "riser"
                    : "review";
          if (cause === "review") {
            // One full-speed tick can overshoot a cell and hit the next wall.
            // Keep the initial shortfall, but check whether the target is reachable.
            const retry = startPovMotion(start);
            retry.vx =
              Math.cos((heading * Math.PI) / 180) * POV_MOTION.runSpeed;
            retry.vz =
              Math.sin((heading * Math.PI) / 180) * POV_MOTION.runSpeed;
            for (let tick = 0; tick < 120; tick++) {
              advancePovMotion(retry, input, yaw, terrain);
              const progress =
                (retry.feet.x - x) * Math.cos((heading * Math.PI) / 180) +
                (retry.feet.z - z) * Math.sin((heading * Math.PI) / 180);
              if (progress >= step - 1e-6) {
                cause = "clearedOnRetry";
                break;
              }
            }
          }
          causes[cause] = (causes[cause] ?? 0) + 1;
          if (cause === "review")
            unexplained.push({ start, heading, end: state.feet });
          if (blockedExamples.length < 20)
            blockedExamples.push({ start, heading, end: state.feet });
        }
      }
      if (!connected) isolatedLayers++;
    }
  }

  const references = map.callouts ?? ascentCallouts;
  const exceptions: { callout: string; reason: string }[] = [];
  const alternateStarts: { callout: string; blocked: Feet; tested: Feet }[] =
    [];
  let routes = 0;
  let advancedRoutes = 0;
  let jumpRoutes = 0;
  for (const reference of references) {
    const label = reference.en;
    const [worldX, worldZ] = labels[map.id]?.[label] ?? [
      reference.x,
      reference.y,
    ];
    const xRef = worldX / 100;
    const zRef = worldZ / 100;
    const yRef = reference.z / 100;
    const ix = Math.round((xRef - x0) / step);
    const iz = Math.round((zRef - z0) / step);
    const candidates: { feet: Feet; score: number }[] = [];
    for (let dz = -20; dz <= 20; dz++) {
      for (let dx = -20; dx <= 20; dx++) {
        const x = x0 + (ix + dx) * step;
        const z = z0 + (iz + dz) * step;
        const heights = agentFloors(x, z, map.id);
        for (const y of heights) {
          if (Math.hypot(x - xRef, z - zRef) > 5) continue;
          const openings = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].filter(
            (theta) =>
              agentFloors(
                x + Math.cos(theta),
                z + Math.sin(theta),
                map.id,
              ).some((height) => Math.abs(height - y) <= POV_MOTION.stepHeight),
          ).length;
          const score =
            Math.hypot(x - xRef, z - zRef) +
            Math.min(Math.abs(y - yRef) * 0.2, 0.9) +
            (4 - openings) * 0.5;
          candidates.push({ feet: { x, y, z }, score });
        }
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    if (!candidates.length) {
      exceptions.push({
        callout: label,
        reason: "no standing surface within 5 m of the callout",
      });
      continue;
    }
    const runFrom = (start: Feet) => {
      let passed = false;
      for (const heading of headings) {
        const yaw = headingToYaw(heading);
        const state = startPovMotion(start);
        for (let tick = 0; tick < 120; tick++)
          advancePovMotion(state, input, yaw, terrain);
        routes++;
        if (Math.hypot(state.feet.x - start.x, state.feet.z - start.z) >= 1) {
          passed = true;
          advancedRoutes++;
        }
      }
      return passed;
    };
    let start = candidates[0].feet;
    if (!runFrom(start)) {
      const blocked = start;
      const tried = [start];
      for (const { feet } of candidates.slice(1)) {
        if (tried.length >= 12) break;
        if (
          tried.some(
            ({ x, y, z }) => Math.hypot(x - feet.x, y - feet.y, z - feet.z) < 1,
          )
        )
          continue;
        tried.push(feet);
        if (runFrom(feet)) {
          start = feet;
          alternateStarts.push({ callout: label, blocked, tested: start });
          break;
        }
      }
      if (start === blocked)
        exceptions.push({
          callout: label,
          reason: "no tested start allowed 1 m of movement",
        });
    }
    for (const heading of headings) {
      const yaw = headingToYaw(heading);
      const jumping = startPovMotion(start);
      for (let tick = 0; tick < 120; tick++) {
        advancePovMotion(
          jumping,
          {
            forward: 1,
            right: 0,
            walk: false,
            crouch: tick >= 10 && tick <= 45,
            jump: tick === 0,
          },
          yaw,
          terrain,
        );
      }
      jumpRoutes++;
      const position = jumping.lastStanding;
      assert(
        terrain
          .floors(position.x, position.z)
          .some((height) => Math.abs(height - position.y) <= 0.026),
        `${map.id}: ${label}: lost standing position`,
      );
    }
  }
  assert.equal(validMapLayers, standingLayers, map.id);
  console.log(
    JSON.stringify({
      map: map.id,
      columns: columns.length,
      standingLayers,
      isolatedLayers,
      stepReplays,
      blockedStepReplays,
      blockedExamples,
      causes,
      unexplained,
      clearanceSamples: clearance
        ? Object.keys(clearance.ceilings).length
        : null,
      callouts: references.length,
      routes,
      advancedRoutes,
      jumpRoutes,
      alternateStarts,
      exceptions,
    }),
  );
}
