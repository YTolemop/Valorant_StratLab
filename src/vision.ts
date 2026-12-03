import { getPlacement } from "./placement";
import { ASCENT } from "./maps";
import ascentVision from "./ascent-vision.json";
import { HORIZONTAL_FOV } from "./board-coordinates";

const MAX_DISTANCE = 55;
const RAY_COUNT = 97;
export type VisibilityGrid = {
  version: number;
  y0: number;
  stepY: number;
  slices: string[];
};
const visibilityByMap = new Map([[ASCENT.id, ascentVision as VisibilityGrid]]);
const slices = new Map<string, Uint8Array>();
export function registerVision(mapId: string, data: VisibilityGrid) {
  if (data.version !== 1 || data.stepY <= 0 || !data.slices.length)
    throw new Error(`Invalid visibility data: ${mapId}`);
  visibilityByMap.set(mapId, data);
  for (const key of slices.keys()) {
    if (key.startsWith(mapId + ":")) slices.delete(key);
  }
}
function blockersAt(
  eyeY: number,
  mapId: string,
  grid: NonNullable<ReturnType<typeof getPlacement>>,
) {
  const visibility = visibilityByMap.get(mapId);
  if (!visibility) return;
  const band = Math.max(
    0,
    Math.min(
      visibility.slices.length - 1,
      Math.round((eyeY - visibility.y0) / visibility.stepY),
    ),
  );
  const key = `${mapId}:${band}`;
  let blockers = slices.get(key);
  if (blockers) {
    slices.delete(key);
    slices.set(key, blockers);
    return blockers;
  }

  blockers = new Uint8Array(grid.width * grid.depth);
  const bytes = atob(visibility.slices[band]);
  let index = 0;
  let delta = 0;
  let shift = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes.charCodeAt(i);
    delta |= (byte & 127) << shift;
    if (byte & 128) {
      shift += 7;
      continue;
    }
    index += delta;
    blockers[index] = 1;
    delta = 0;
    shift = 0;
  }
  slices.set(key, blockers);
  if (slices.size > 32) slices.delete(slices.keys().next().value!);
  return blockers;
}

/** Eye-level visibility preview, expressed as world offsets from the agent. */
export function visionPolygon(
  x: number,
  z: number,
  eyeY: number,
  heading: number,
  mapId = ASCENT.id,
): number[] {
  const grid = getPlacement(mapId);
  if (!grid) return [];
  const blockers = blockersAt(eyeY, mapId, grid);
  if (!blockers) return [];
  const start = ((heading - HORIZONTAL_FOV / 2) * Math.PI) / 180;
  const angleStep = (HORIZONTAL_FOV * Math.PI) / 180 / (RAY_COUNT - 1);
  const sample = grid.step / 2;
  const points = [0, 0];
  for (let ray = 0; ray < RAY_COUNT; ray++) {
    const direction = start + ray * angleStep;
    const dx = Math.cos(direction);
    const dz = Math.sin(direction);
    let distance = grid.step * 1.5;
    for (; distance < MAX_DISTANCE; distance += sample) {
      const ix = Math.round((x + distance * dx - grid.x0) / grid.step);
      const iz = Math.round((z + distance * dz - grid.z0) / grid.step);
      if (
        ix < 0 ||
        ix >= grid.width ||
        iz < 0 ||
        iz >= grid.depth ||
        blockers[iz * grid.width + ix]
      )
        break;
    }
    points.push(dx * distance, dz * distance);
  }
  return points;
}
