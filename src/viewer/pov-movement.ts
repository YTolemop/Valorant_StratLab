import { exitDoor, pawnFloors, pawnWall, surveyed } from "../pawn-surfaces";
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
import { footprintAt } from "./footprint";
import { movementHitsWall } from "../vision";
import { POV_MOTION, type PovTerrain } from "./pov-controller";

export {
  advancePovMotion,
  POV_MOTION,
  povEyeY,
  startPovMotion,
} from "./pov-controller";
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
  const maxX = Math.min(
    grid.width - 1,
    Math.floor((x + radius - grid.x0) / grid.step),
  );
  const minZ = Math.max(0, Math.ceil((z - radius - grid.z0) / grid.step));
  const maxZ = Math.min(
    grid.depth - 1,
    Math.floor((z + radius - grid.z0) / grid.step),
  );
  const heights = new Set<number>();
  for (let iz = minZ; iz <= maxZ; iz++) {
    for (let ix = minX; ix <= maxX; ix++) {
      const sampleX = grid.x0 + ix * grid.step;
      const sampleZ = grid.z0 + iz * grid.step;
      if (Math.hypot(sampleX - x, sampleZ - z) > radius) continue;
      for (const cm of grid.cells[iz * grid.width + ix] ?? []) {
        if (!isRoofSupport(sampleX, sampleZ, cm / 100, mapId))
          heights.add(cm / 100);
      }
    }
  }
  return [...heights];
}

// Surveyed Ascent stairs and paving seams. Only reconcile heights on the
// affected storey. Retain independent floors above the underpass.
const ascentTreads = [
  // x bounds, z bounds, foot-height bounds
  [-9.25, -6.25, -80.75, -78.75, 1, 3],
  [-22.75, -19.75, -85.5, -83.5, -1, 1],
  [-13.8, -12.2, -43, -39, 1, 1.76],
  [-45.5, -44.5, -71.6, -70.99, -1.1, -0.8],
  [-5.55, -4.95, 7.74, 8, -1.15, -0.8],
] as const;

export function mapPovTerrain(
  mapId: string,
  clearance?: MovementClearance,
): PovTerrain {
  const grid = getPlacement(mapId);
  const contactGrid = grid?.contact;
  const footprint = footprintAt(mapId);
  const bind = mapId === "bind" && surveyed(mapId);
  const column = (x: number, z: number) => placementColumnAt(grid, x, z);
  return {
    contains: (x, z) => column(x, z) >= 0,
    closedMap: mapId === ASCENT.id && !!contactGrid,
    requireLanding: true,
    // A Short enters the portal from +Z. The exported target is above the
    // B exit floor, so snap to the local standing layer instead of the marker.
    transition: bind ? (from,x,z) => {
      if (exitDoor(x,5,z) && from.y >= 4 && from.y < 8 && from.z < -24.67 && z >= -24.67) return false;
      if (from.z >= 4.31156 && z < 4.31156 && x >= 92.5 && x <= 96 &&
          from.y >= 1.9 && from.y <= 3.5) {
        const y = agentFloors(89,-17,mapId).find(h => Math.abs(h-5)<.2);
        if (y !== undefined) return { x:89,y,z:-17 };
      }
    } : undefined,
    floors: (x, z, crouching) => {
      let standing = agentFloors(x, z, mapId);
      const edge = footprint(x,z);
      if (edge?.[4] === 3) {
        const top = edge[3] / 100;
        const nearest = standing.reduce((best, h, i) =>
          Math.abs(h - top) < (best < 0 ? .43001 : Math.abs(standing[best] - top)) ? i : best, -1);
        if (nearest >= 0 && !isRoofSupport(x,z,top,mapId) &&
            !hitsPlacementSolid(grid,x,z,top,POV_MOTION.standingHeight))
          standing = standing.map((h,i) => i === nearest ? top : h);
      } else if (edge && !standing.some(h=>Math.abs(h-edge[3]/100)<.44) &&
          !isRoofSupport(x,z,edge[3]/100,mapId) &&
          !hitsPlacementSolid(grid,x,z,edge[3]/100,POV_MOTION.standingHeight))
        standing.push(edge[3]/100);
      const key = column(x, z);
      const low =
        crouching &&
        clearance?.crouch[key]?.filter(
          (cm) => !grid?.excludedCrouch?.[key]?.includes(cm),
        );
      standing = pawnFloors(mapId,x,z,standing);
      return low
        ? [
            ...standing,
            ...low
              .map((y) => y / 100)
              .filter(
                (y) =>
                  !isRoofSupport(x, z, y, mapId) &&
                  !hitsPlacementSolid(
                    grid,
                    x,
                    z,
                    y,
                    POV_MOTION.crouchingHeight,
                  ),
              ),
          ]
        : standing;
    },
    contactFloors: contactGrid
      ? (x, z) => {
          const heights = (
            contactGrid.cells[placementColumnAt(contactGrid, x, z)] ?? []
          ).map((cm) => cm / 100);
          const ramp = rampSupportAt(grid, x, z);
          if (ramp !== undefined) heights.push(ramp);
          heights.push(...obstacleSupportsAt(grid, x, z));
          const notRoof = (y: number) => !isRoofSupport(x, z, y, mapId);
          let contacts = heights.filter(notRoof);
          const radius = contactGrid.footprintRadius;
          if (!contacts.length && radius) {
            contacts = floorSamplesUnderFootprint(
              contactGrid,
              x,
              z,
              radius,
              mapId,
            ).filter(notRoof);
            if (!contacts.length && grid)
              contacts = floorSamplesUnderFootprint(
                grid,
                x,
                z,
                0.31,
                mapId,
              ).filter(notRoof);
          }
          // A previous tread inside the footprint can disagree with the
          // standing grid and block the next step as if it were a wall.
          if (mapId === ASCENT.id && contacts.length) {
            for (const [left, right, near, far, low, high] of ascentTreads) {
              if (x < left || x > right || z < near || z > far) continue;
              const standing = agentFloors(x, z, mapId).filter(
                (h) => h >= low && h <= high,
              );
              if (
                !standing.length ||
                !contacts.some((h) =>
                  standing.some((y) => Math.abs(y - h) <= 0.25),
                )
              )
                break;
              return contacts
                .filter(
                  (h) =>
                    !standing.some(
                      (y) => Math.abs(y - h) <= POV_MOTION.stepHeight,
                    ),
                )
                .concat(standing);
            }
          }
          return pawnFloors(mapId,x,z,contacts);
        }
      : undefined,
    hitsSolid: (x,z,y,height) =>
      pawnWall(mapId,x,z,y,height) ||
      (!(bind && exitDoor(x,y,z)) && ((!!grid?.contact?.solids?.length && hitsPlacementSolid(grid,x,z,y,height)) ||
      (height >= POV_MOTION.standingHeight && footprint(x,z,y)?.[4] === 1))),
    hitsWall: (x,z,y,height) => {
      if (pawnWall(mapId,x,z,y,height)) return true;
      if (bind && exitDoor(x,y,z)) return false;
      const sample = height === POV_MOTION.standingHeight ? footprint(x,z,y) : undefined;
      return sample ? sample[4] === 1 : movementHitsWall(x,z,y,height,mapId);
    },
    ceiling: (x, z, y) => {
      const values = clearance?.ceilings[column(x, z)];
      const above = values?.find((value) => value / 100 >= y + 0.75);
      return above === undefined ? Infinity : above / 100;
    },
  };
}
