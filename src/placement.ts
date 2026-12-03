import ascentGrid from "./ascent-surfaces.json";
import { ASCENT, mapDefinition } from "./maps";
import callouts from "./ascent-callouts.json";
import verifiedCorrections from "./map-standing-corrections.json";

export type PlacementGrid = {
  version: number;
  step: number;
  x0: number;
  z0: number;
  width: number;
  depth: number;
  cells: Record<string, number[]>;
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

export function correctPlacementGrid(mapId: string, grid: PlacementGrid) {
  const updates = corrections[mapId];
  if (!updates || updates.revision !== mapDefinition(mapId).revision)
    return grid;
  const cells = { ...grid.cells };
  for (const { x, z, unsupportedCm, supportedCm, addSupportedCm } of updates.cells) {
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
  return { ...grid, cells };
}

const grids = new Map<string, PlacementGrid>([
  [ASCENT.id, correctPlacementGrid(ASCENT.id, ascentGrid)],
]);
export const getPlacement = (mapId: string) => grids.get(mapId);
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
  if (!nearest) return [];

  return nearest.heights.map((y) => {
    const matching = corners.map(({ heights }) =>
      heights.length ? closest(heights, y) : NaN,
    );
    // Interpolate gentle ramps, keeping the sampled height at steps and ledges.
    if (matching.every((height) => Math.abs(height - y) <= 20)) {
      const height = matching.reduce(
        (sum, h, i) => sum + h * corners[i].weight,
        0,
      );
      return Math.round(height * 10) / 1000;
    }
    return y / 100;
  });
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
    const ground = closest(floors, preferred);
    return Math.abs(ground - preferred) <= 1.5 ? ground : null;
  }
  if (mapId !== ASCENT.id) return Math.max(...floors);
  const nearby = nearbyFloor(x, z);
  const automaticFloors = floors.filter((height) => height <= nearby + 5);
  return automaticFloors.length ? Math.max(...automaticFloors) : null;
}
