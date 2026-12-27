import { pawnFloors } from "./pawn-surfaces";
import ascentProps from "./ascent-prop-solids.json";
import ascentGrid from "./ascent-surfaces.json";
import { ASCENT, mapDefinition } from "./maps";
import callouts from "./ascent-callouts.json";
import verifiedCorrections from "./map-standing-corrections.json";

type PlacementSolid = {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  // Rotate the XZ footprint about the centre of these bounds.
  yaw?: number;
  // An open crate rim can catch the capsule without being a placement point.
  centeredTop?: boolean;
  walkableTop?: boolean;
};

export type PlacementGrid = {
  version: number;
  step: number;
  x0: number;
  z0: number;
  width: number;
  depth: number;
  cells: Record<string, number[]>;
  roofCells?: Record<string, number[]>;
  excludedCrouch?: Record<string, number[]>;
  obstacleTops?: Record<string, number[]>;
  contact?: {
    step: number;
    x0: number;
    z0: number;
    width: number;
    depth: number;
    cells: Record<string, number[]>;
    footprintRadius?: number;
    solids?: PlacementSolid[];
    ramps?: { minX: number; maxX: number; minZ: number; maxZ: number; yAtMinZ: number; yAtMaxZ: number }[];
  };
};
type StandingCorrection = {
  x: number;
  z: number;
  unsupportedCm?: number[];
  supportedCm?: number;
  addSupportedCm?: number;
};

const corrections: Record<
  string,
  { revision: string; cells: StandingCorrection[] }
> = verifiedCorrections;

const matchesSurface = (heights: number[] | undefined, cm: number) =>
  heights?.some((height) => Math.abs(height - cm) <= 12) ?? false;

export function placementColumnAt(
  grid: Pick<PlacementGrid, "x0" | "z0" | "step" | "width" | "depth"> | undefined,
  x: number,
  z: number,
) {
  if (!grid) return -1;
  const ix = Math.round((x - grid.x0) / grid.step);
  const iz = Math.round((z - grid.z0) / grid.step);
  return ix >= 0 && iz >= 0 && ix < grid.width && iz < grid.depth
    ? iz * grid.width + ix
    : -1;
}

export function correctPlacementGrid(mapId: string, grid: PlacementGrid) {
  const updates = corrections[mapId];
  const edits =
    updates && updates.revision === mapDefinition(mapId).revision
      ? updates.cells
      : [];
  // The contiguous Adobe roof above Bind Lamps is not the interior floor.
  // Keep the lower wooden walkway, even where both layers share a column.
  if (mapId === "bind" && mapDefinition(mapId).revision === "bind-83dcb7a2b2512656") {
    const roofCells = { ...grid.roofCells };
    const pending = new Set([placementColumnAt(grid, 108.75, 8.5)]);
    for (const key of pending) {
      const x = grid.x0 + (key % grid.width) * grid.step;
      const z = grid.z0 + Math.floor(key / grid.width) * grid.step;
      if (x < 106.5 || x > 111.25 || z < -0.25 || z > 10.75) continue;
      const roof = grid.cells[key]?.filter(h => h >= 1080 && h <= 1087);
      if (!roof?.length) continue;
      roofCells[key] = [...new Set([...(roofCells[key] ?? []), ...roof])];
      for (const d of [1,-1,grid.width,-grid.width]) pending.add(key+d);
    }
    grid = { ...grid, roofCells };
  }
  if (!edits.length && !grid.roofCells) return grid;
  const cells = { ...grid.cells };
  for (const { x, z, unsupportedCm, supportedCm, addSupportedCm } of edits) {
    const fx = (x - grid.x0) / grid.step;
    const fz = (z - grid.z0) / grid.step;
    const ix = Math.round(fx);
    const iz = Math.round(fz);
    if (
      Math.abs(fx - ix) > 1e-6 ||
      Math.abs(fz - iz) > 1e-6 ||
      ix < 0 ||
      iz < 0 ||
      ix >= grid.width ||
      iz >= grid.depth
    )
      continue;
    const key = iz * grid.width + ix;
    const existing = cells[key];
    if (existing && unsupportedCm) {
      const retained = existing.filter((y) => !unsupportedCm.includes(y));
      if (retained.length) cells[key] = retained;
      else if (supportedCm !== undefined) cells[key] = [supportedCm];
      else delete cells[key];
    } else if (!existing && !unsupportedCm && supportedCm !== undefined) {
      cells[key] = [supportedCm];
    }
    if (addSupportedCm !== undefined) {
      const heights = cells[key] ?? [];
      if (!heights.some((height) => Math.abs(height - addSupportedCm) < 10))
        cells[key] = [...heights, addSupportedCm].sort((a, b) => a - b);
    }
  }
  for (const [key, roofs] of Object.entries(grid.roofCells ?? {})) {
    const existing = cells[key];
    if (!existing) continue;
    const floors = existing.filter((height) => !matchesSurface(roofs, height));
    if (floors.length) cells[key] = floors;
    else delete cells[key];
  }
  return { ...grid, cells };
}

const grids = new Map<string, PlacementGrid>([
  [ASCENT.id, correctPlacementGrid(ASCENT.id, {
    ...ascentGrid,
    contact: {
      ...ascentGrid.contact,
      solids: [...ascentGrid.contact.solids, ...ascentProps],
    },
  })],
]);
export const getPlacement = (mapId: string) => grids.get(mapId);

const footprintRadius = 0.31;
const solidBucketSize = 4;

type IndexedSolid = {
  solid: PlacementSolid;
  x: number; z: number;
  halfX: number; halfZ: number;
  cos: number; sin: number;
};

const solidBuckets = new WeakMap<PlacementSolid[], Map<string, IndexedSolid[]>>();

function nearbySolids(grid: PlacementGrid | undefined, x: number, z: number) {
  const solids = grid?.contact?.solids;
  if (!solids?.length) return [];
  let buckets = solidBuckets.get(solids);
  if (!buckets) {
    buckets = new Map();
    for (const solid of solids) {
      const item = {
        solid,
        x: (solid.minX + solid.maxX) / 2,
        z: (solid.minZ + solid.maxZ) / 2,
        halfX: (solid.maxX - solid.minX) / 2,
        halfZ: (solid.maxZ - solid.minZ) / 2,
        cos: Math.cos(solid.yaw ?? 0),
        sin: Math.sin(solid.yaw ?? 0),
      };
      const extentX = Math.abs(item.cos) * item.halfX + Math.abs(item.sin) * item.halfZ + footprintRadius;
      const extentZ = Math.abs(item.sin) * item.halfX + Math.abs(item.cos) * item.halfZ + footprintRadius;
      const minX = Math.floor((item.x - extentX) / solidBucketSize);
      const maxX = Math.floor((item.x + extentX) / solidBucketSize);
      const minZ = Math.floor((item.z - extentZ) / solidBucketSize);
      const maxZ = Math.floor((item.z + extentZ) / solidBucketSize);
      for (let iz = minZ; iz <= maxZ; iz++) {
        for (let ix = minX; ix <= maxX; ix++) {
          const key = `${ix},${iz}`;
          const bucket = buckets.get(key);
          if (bucket) bucket.push(item);
          else buckets.set(key, [item]);
        }
      }
    }
    solidBuckets.set(solids, buckets);
  }
  return buckets.get(`${Math.floor(x / solidBucketSize)},${Math.floor(z / solidBucketSize)}`) ?? [];
}

function overlapsSolidFootprint(
  item: IndexedSolid,
  x: number,
  z: number,
  radius = footprintRadius,
) {
  const xOffset = x - item.x;
  const zOffset = z - item.z;
  const dx = Math.max(Math.abs(xOffset * item.cos + zOffset * item.sin) - item.halfX, 0);
  const dz = Math.max(Math.abs(-xOffset * item.sin + zOffset * item.cos) - item.halfZ, 0);
  return dx * dx + dz * dz <= radius * radius;
}

export function obstacleSupportsAt(
  grid: PlacementGrid | undefined,
  x: number,
  z: number,
  forPlacement = false,
) {
  const heights: number[] = [];
  for (const item of nearbySolids(grid, x, z)) {
    const radius = forPlacement && item.solid.centeredTop ? 0 : footprintRadius;
    if (item.solid.walkableTop && overlapsSolidFootprint(item, x, z, radius)) {
      heights.push(item.solid.maxY);
    }
  }
  return heights;
}

export function hitsPlacementSolid(
  grid: PlacementGrid | undefined,
  x: number,
  z: number,
  feetY: number,
  height: number,
) {
  return nearbySolids(grid, x, z).some((item) => {
    const { solid } = item;
    if (feetY >= solid.maxY - 0.025 || feetY + height <= solid.minY + 0.025) return false;
    return overlapsSolidFootprint(item, x, z);
  });
}
export function isRoofSupport(x: number, z: number, y: number, mapId: string) {
  const grid = getPlacement(mapId);
  return matchesSurface(grid?.roofCells?.[placementColumnAt(grid, x, z)], y * 100);
}
export function registerPlacement(mapId: string, data: PlacementGrid) {
  if (
    data.version !== 2 ||
    data.step <= 0 ||
    data.width < 2 ||
    data.depth < 2 ||
    !data.cells
  )
    throw new Error(`Invalid placement data: ${mapId}`);
  grids.set(mapId, correctPlacementGrid(mapId, data));
}
const closest = (heights: number[], reference: number) =>
  heights.reduce((best, y) =>
    Math.abs(y - reference) < Math.abs(best - reference) ? y : best,
  );
const groundReferences = callouts.map(({ x, y, z }) => ({
  x: x / 100,
  z: y / 100,
  height: z / 100,
}));

function nearbyFloor(x: number, z: number) {
  const distance = (point: (typeof groundReferences)[number]) =>
    (point.x - x) ** 2 + (point.z - z) ** 2;
  return groundReferences.reduce((nearest, point) =>
    distance(point) < distance(nearest) ? point : nearest,
  ).height;
}

export function rampSupportAt(grid: PlacementGrid | undefined, x: number, z: number) {
  const ramp = grid?.contact?.ramps?.find(({ minX, maxX, minZ, maxZ }) =>
    x >= minX && x <= maxX && z >= minZ && z <= maxZ,
  );
  if (!ramp) return undefined;
  const fraction = (z - ramp.minZ) / (ramp.maxZ - ramp.minZ);
  return ramp.yAtMinZ + (ramp.yAtMaxZ - ramp.yAtMinZ) * fraction;
}
/** Valid standing heights near a position, in meters above the map origin. */
export function agentFloors(x: number, z: number, mapId = ASCENT.id): number[] {
  const grid = getPlacement(mapId);
  if (!grid) return [];
  const { cells } = grid;
  const fx = (x - grid.x0) / grid.step;
  const fz = (z - grid.z0) / grid.step;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  if (ix < 0 || iz < 0 || ix + 1 >= grid.width || iz + 1 >= grid.depth)
    return [];

  const tx = fx - ix;
  const tz = fz - iz;
  const corners = [
    [0, 0, (1 - tx) * (1 - tz)],
    [1, 0, tx * (1 - tz)],
    [0, 1, (1 - tx) * tz],
    [1, 1, tx * tz],
  ].map(([dx, dz, weight]) => ({
    distance: Math.hypot(tx - dx, tz - dz),
    heights: cells[String((iz + dz) * grid.width + ix + dx)] ?? [],
    weight,
  }));
  const nearest = corners
    .filter(
      ({ distance, heights }) =>
        heights.length && distance <= Math.SQRT1_2 + 1e-6,
    )
    .sort((a, b) => a.distance - b.distance)[0];
  const roofs = grid.roofCells?.[placementColumnAt(grid, x, z)];
  const floors = nearest?.heights.map((y) => {
    const matching = corners.map(({ heights }) =>
      heights.length ? closest(heights, y) : NaN,
    );
    // Interpolate gentle ramps, keeping the sampled height at steps and ledges.
    if (matching.every((height) => Math.abs(height - y) <= 20)) {
      const height = matching.reduce(
        (sum, h, i) => sum + h * corners[i].weight,
        0,
      );
      const interpolated = Math.round(height * 10) / 1000;
      // Interpolation near a roof edge can cross into the excluded height band.
      // Keep the sampled step there. The final roof filter still checks this layer.
      return matchesSurface(roofs, interpolated * 100) ? y / 100 : interpolated;
    }
    return y / 100;
  }) ?? [];
  // The continuous stair collider joins the landings across the visual risers.
  const rampY = rampSupportAt(grid, x, z);
  if (rampY !== undefined) {
    for (let index = floors.length - 1; index >= 0; index--) {
      if (Math.abs(floors[index] - rampY) <= 0.24) floors.splice(index, 1);
    }
    floors.push(rampY);
  }
  for (const top of obstacleSupportsAt(grid, x, z, true)) {
    if (!floors.some(y => Math.abs(y - top) < 0.025)) floors.push(top);
  }
  const eligible = roofs
    ? floors.filter((height) => !matchesSurface(roofs, height * 100))
    : floors;
  return pawnFloors(mapId, x, z, grid.contact?.solids?.length
    ? eligible.filter(y => !hitsPlacementSolid(grid, x, z, y, 2))
    : eligible);
}

export function agentGround(
  x: number,
  z: number,
  preferred: number | null = null,
  _previousHeight: number | null = null,
  mapId = ASCENT.id,
): number | null {
  const floors = agentFloors(x, z, mapId);
  if (floors.length === 0) return null;
  if (preferred !== null) {
    if (isRoofSupport(x, z, preferred, mapId)) return null;
    const ground = closest(floors, preferred);
    return Math.abs(ground - preferred) <= 1.5 ? ground : null;
  }
  if (mapId !== ASCENT.id) return Math.max(...floors);
  const nearby = nearbyFloor(x, z);
  const grid = getPlacement(mapId);
  const tops = grid?.obstacleTops?.[placementColumnAt(grid, x, z)];
  const automaticFloors = floors.filter(
    (height) => height <= nearby + 5 || matchesSurface(tops, height * 100),
  );
  return automaticFloors.length ? Math.max(...automaticFloors) : null;
}
