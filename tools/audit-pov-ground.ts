import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { headingToYaw } from "../src/domain";
import { ASCENT, mapDefinition } from "../src/maps";
import {
  agentFloors,
  registerPlacement,
  type PlacementGrid,
} from "../src/placement";
import {
  advancePovMotion,
  mapPovTerrain,
  POV_MOTION,
  startPovMotion,
} from "../src/viewer/pov-movement";
import { registerVision } from "../src/vision";

type Mark = {
  cell: number;
  x: number;
  y: number;
  z: number;
  reason: "missing-floor" | "fall";
};
type GroundReference = PlacementGrid & {
  mapId: string;
  revision: string;
  bodyRadius: number;
  bodyHeight: number;
};
type GroundReport = { mapId: string; revision: string; marks: Mark[] };

const [mapId, referencePath, outputPath, previousPath] = process.argv.slice(2);
assert(
  mapId && referencePath && outputPath,
  "Pass a map ID, a geometry reference and an output path. Optionally pass the previous report to retest its marks.",
);
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const map = mapDefinition(mapId);
const reference: GroundReference = read(referencePath);
const previous: GroundReport | undefined = previousPath
  ? read(previousPath)
  : undefined;
assert(reference.mapId === mapId && reference.revision === map.revision);
assert(
  Object.keys(reference.cells).length > 0,
  "The geometry reference contains no standing surfaces",
);
assert(
  !previous || (previous.mapId === mapId && previous.revision === map.revision),
);
assert(
  reference.bodyRadius > 0 &&
    reference.bodyHeight === POV_MOTION.standingHeight,
);

const assets = `public/maps/${mapId}`;
const placement: PlacementGrid = read(
  process.env.STRATLAB_AUDIT_PLACEMENT ??
    (mapId === ASCENT.id
      ? "src/ascent-surfaces.json"
      : `${assets}/placement.json`),
);
const clearance = read(`${assets}/pov-clearance.json`);
assert.equal(clearance.revision, map.revision);
for (const key of ["step", "x0", "z0", "width", "depth"] as const) {
  assert.equal(
    reference[key],
    placement[key],
    `The geometry reference must use the placement grid's ${key}`,
  );
}
const { step, x0, z0, width, depth } = reference;
assert(
  step <= reference.bodyRadius,
  "Sample more densely than the character's footprint radius",
);
const geometry = `${mapId}-audit-geometry`;
registerPlacement(geometry, reference);
registerPlacement(mapId, placement);
registerVision(
  mapId,
  read(
    mapId === ASCENT.id ? "src/ascent-vision.json" : `${assets}/vision.json`,
  ),
);
const terrain = mapPovTerrain(mapId, clearance);

const footprint = 2 * reference.bodyRadius;
const halfWindow = 5 * footprint;
const localCells = (mark: Mark) => {
  const firstX = Math.max(0, Math.ceil((mark.x - halfWindow - x0) / step));
  const lastX = Math.min(width, Math.ceil((mark.x + halfWindow - x0) / step));
  const firstZ = Math.max(0, Math.ceil((mark.z - halfWindow - z0) / step));
  const lastZ = Math.min(depth, Math.ceil((mark.z + halfWindow - z0) / step));
  const cells: number[] = [];
  for (let iz = firstZ; iz < lastZ; iz++) {
    for (let ix = firstX; ix < lastX; ix++) cells.push(iz * width + ix);
  }
  return cells;
};
const scopedCells = previous ? new Set<number>() : undefined;
if (scopedCells && previous) {
  for (const old of previous.marks) {
    for (const cell of localCells(old)) scopedCells.add(cell);
  }
}
const marks = new Map<string, Mark>();
const closest = (values: number[], y: number) =>
  values.reduce<number | undefined>(
    (best, value) =>
      best === undefined || Math.abs(value - y) < Math.abs(best - y)
        ? value
        : best,
    undefined,
  );
const mark = (
  reason: Mark["reason"],
  cell: number,
  x: number,
  y: number,
  z: number,
) => {
  const key = `${cell}:${Math.round(100 * y)}`;
  if (!marks.has(key)) marks.set(key, { cell, x, y, z, reason });
};

let layers = 0;
let columns = 0;
let replays = 0;
let completed = 0;
let blocked = 0;
let discontinuities = 0;
const walk = { forward: 1, right: 0, walk: true, crouch: false, jump: false };
const directions = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
].map(([dx, dz], dir) => ({
  dx,
  dz,
  yaw: headingToYaw(dir * 45),
  norm: Math.hypot(dx, dz),
}));

for (const [rawCell, heights] of Object.entries(reference.cells)) {
  const cell = Number(rawCell);
  if (scopedCells && !scopedCells.has(cell)) continue;
  columns++;
  const ix = cell % width;
  const iz = Math.floor(cell / width);
  const x = x0 + ix * step;
  const z = z0 + iz * step;
  const available = terrain.floors(x, z);
  for (const cm of heights) {
    layers++;
    const y = cm / 100;
    const ground = closest(available, y);
    if (ground === undefined || Math.abs(y - ground) > 0.15) {
      mark("missing-floor", cell, x, y, z);
      continue;
    }
    for (const { dx, dz, yaw, norm } of directions) {
      const tx = ix + dx;
      const tz = iz + dz;
      if (tx < 0 || tx >= width || tz < 0 || tz >= depth) continue;
      const targetCell = tz * width + tx;
      if (scopedCells && !scopedCells.has(targetCell)) continue;
      const targets = reference.cells[targetCell];
      if (!targets) continue;
      const targetCm = closest(targets, cm)!;
      if (Math.abs(targetCm - cm) > POV_MOTION.stepHeight * 100) continue;

      const targetY = targetCm / 100;
      const midpoint = closest(
        agentFloors(x + (dx * step) / 2, z + (dz * step) / 2, geometry),
        (y + targetY) / 2,
      );
      if (
        midpoint === undefined ||
        Math.abs(midpoint - y) > POV_MOTION.stepHeight ||
        Math.abs(midpoint - targetY) > POV_MOTION.stepHeight
      ) {
        discontinuities++;
        continue;
      }

      replays++;
      const state = startPovMotion({ x, y: ground, z });
      state.vx = (dx * POV_MOTION.walkSpeed) / norm;
      state.vz = (dz * POV_MOTION.walkSpeed) / norm;
      const distance = norm * step;
      const tickLimit =
        Math.ceil(distance / (POV_MOTION.walkSpeed * POV_MOTION.tick)) + 14;
      for (let tick = 0; tick < tickLimit; tick++) {
        advancePovMotion(state, walk, yaw, terrain);
        const progress =
          ((state.feet.x - x) * dx + (state.feet.z - z) * dz) /
          (dx * dx + dz * dz) /
          step;
        const arrived =
          progress >=
          1 - (POV_MOTION.walkSpeed * POV_MOTION.tick) / distance / 2;
        if (!state.grounded) {
          const expected = y + (targetY - y) * Math.min(1, progress);
          const surface = closest(
            agentFloors(state.feet.x, state.feet.z, geometry),
            expected,
          );
          if (
            surface !== undefined &&
            Math.abs(surface - expected) <= POV_MOTION.stepHeight &&
            (state.feet.y < surface - 0.025 ||
              (arrived && state.feet.y < surface + 0.025))
          ) {
            mark("fall", targetCell, x0 + tx * step, targetY, z0 + tz * step);
            break;
          }
        }
        if (arrived) {
          completed++;
          break;
        }
        if (tick === tickLimit - 1) blocked++;
      }
    }
  }
}

const markedCells = new Set(Array.from(marks.values(), ({ cell }) => cell));
const unresolvedWindows = previous?.marks.filter((old) =>
  localCells(old).some((cell) => markedCells.has(cell)),
).length;
const report = {
  mapId,
  revision: map.revision,
  step,
  footprint,
  windowSize: footprint * 10,
  columns,
  layers,
  replays,
  completed,
  blocked,
  discontinuities,
  fallingReplays: replays - completed - blocked,
  missingFloors: Array.from(marks.values()).filter(
    ({ reason }) => reason === "missing-floor",
  ).length,
  falls: Array.from(marks.values()).filter(({ reason }) => reason === "fall")
    .length,
  retestedWindows: previous?.marks.length,
  unresolvedWindows,
  marks: Array.from(marks.values()),
};
writeFileSync(outputPath, JSON.stringify(report));
const { marks: marked, ...summary } = report;
console.log(
  JSON.stringify({
    ...summary,
    marks: marked.length,
    examples: marked.slice(0, 5),
  }),
);
if (marked.length || unresolvedWindows) process.exitCode = 1;
