import { ASCENT, mapDefinition } from "../maps";
import {
  agentFloors,
  getPlacement,
  hitsPlacementSolid,
  isRoofSupport,
  obstacleSupportsAt,
  placementColumnAt,
  rampSupportAt,
  type PlacementGrid,
} from "../placement";
import { movementHitsWall } from "../vision";
import { POV_MOTION, type PovTerrain } from "./pov-controller";

export { advancePovMotion, POV_MOTION, povEyeY, startPovMotion } from "./pov-controller";
export type { Feet, PovMotion, PovTerrain } from "./pov-controller";

type MovementClearance = {
  version: number;
  revision: string;
  ceilings: Record<string, number[]>;
  crouch: Record<string, number[]>;
};
const clearanceByMap = new Map<
  string,
  Promise<MovementClearance | undefined>
>();

export function loadPovClearance(mapId: string) {
  const revision = mapDefinition(mapId).revision;
  let request = clearanceByMap.get(mapId);
  if (!request) {
    request = fetch(`/maps/${mapId}/pov-clearance.json?v=${revision}`)
      .then(async (response) => {
        if (!response.ok) return;
        const data: MovementClearance = await response.json();
        if (data.version === 1 && data.revision === revision) return data;
      })
      .catch(() => undefined);
    clearanceByMap.set(mapId, request);
  }
  return request;
}

function floorSamplesUnderFootprint(
  grid: Pick<PlacementGrid, "x0" | "z0" | "step" | "width" | "depth" | "cells">,
  x: number,
  z: number,
  radius: number,
  mapId: string,
) {
  const minX = Math.max(0, Math.ceil((x - radius - grid.x0) / grid.step));
  const maxX = Math.min(grid.width - 1, Math.floor((x + radius - grid.x0) / grid.step));
  const minZ = Math.max(0, Math.ceil((z - radius - grid.z0) / grid.step));
  const maxZ = Math.min(grid.depth - 1, Math.floor((z + radius - grid.z0) / grid.step));
  const heights = new Set<number>();
  for (let iz = minZ; iz <= maxZ; iz++) {
    for (let ix = minX; ix <= maxX; ix++) {
      const sampleX = grid.x0 + ix * grid.step;
      const sampleZ = grid.z0 + iz * grid.step;
      if (Math.hypot(sampleX - x, sampleZ - z) > radius) continue;
      for (const cm of grid.cells[iz * grid.width + ix] ?? []) {
        if (!isRoofSupport(sampleX, sampleZ, cm / 100, mapId)) heights.add(cm / 100);
      }
    }
  }
  return [...heights];
}

export function mapPovTerrain(
  mapId: string,
  clearance?: MovementClearance,
): PovTerrain {
  const grid = getPlacement(mapId);
  const contactGrid = grid?.contact;
  const column = (x: number, z: number) => placementColumnAt(grid, x, z);
  return {
    contains: (x, z) => column(x, z) >= 0,
    closedMap: mapId === ASCENT.id && !!contactGrid,
    requireLanding: true,
    floors: (x, z, crouching) => {
      const standing = agentFloors(x, z, mapId);
      const key = column(x, z);
      const low = crouching && clearance?.crouch[key]?.filter(
        cm => !grid?.excludedCrouch?.[key]?.includes(cm),
      );
      return low
        ? [
            ...standing,
            ...low.map((y) => y / 100).filter((y) =>
              !isRoofSupport(x, z, y, mapId) &&
              !hitsPlacementSolid(grid, x, z, y, POV_MOTION.crouchingHeight)
            ),
          ]
        : standing;
    },
    contactFloors: contactGrid
      ? (x, z) => {
          const heights = (contactGrid.cells[placementColumnAt(contactGrid, x, z)] ?? [])
            .map(cm => cm / 100);
          const ramp = rampSupportAt(grid, x, z);
          if (ramp !== undefined) heights.push(ramp);
          heights.push(...obstacleSupportsAt(grid, x, z));
          const notRoof = (y: number) => !isRoofSupport(x, z, y, mapId);
          const contacts = heights.filter(notRoof);
          const radius = contactGrid.footprintRadius;
          if (contacts.length || !radius) return contacts;

          // A measured floor can still support the character if the centre is between samples.
          const measured = floorSamplesUnderFootprint(contactGrid, x, z, radius, mapId).filter(notRoof);
          return measured.length || !grid
            ? measured
            : floorSamplesUnderFootprint(grid, x, z, 0.31, mapId).filter(notRoof);
        }
      : undefined,
    hitsSolid: grid?.contact?.solids?.length
      ? (x, z, y, height) => hitsPlacementSolid(grid, x, z, y, height)
      : undefined,
    hitsWall: (x: number, z: number, y: number, height: number) =>
      movementHitsWall(x, z, y, height, mapId),
    ceiling: (x, z, y) => {
      const values = clearance?.ceilings[column(x, z)];
      const above = values?.find((value) => value / 100 >= y + 0.75);
      return above === undefined ? Infinity : above / 100;
    },
  };
}
