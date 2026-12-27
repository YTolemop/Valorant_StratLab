import mound from "./lotus-mound-heights.json";
import { hasMap, mapDefinition } from "./maps";

// Measurements in world metres from the corresponding BVPawn and Gameplay exports.
const revisions: Record<string, string> = {
  haven: "haven-97a8f0e2c76709de",
  bind: "bind-83dcb7a2b2512656",
  pearl: "pearl-b597f13561962955",
  breeze: "breeze-a91e3ca0a2f814eb",
  lotus: "lotus-1755f83eef911c0e",
  sunset: "sunset-15c696e9a18c3fa2",
};
export const surveyed = (id: string) =>
  hasMap(id) && revisions[id] === mapDefinition(id).revision;

// Cylinder overlap in the local axes of a vertical box.
function overlaps(
  x: number,
  z: number,
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  width: number,
) {
  const len = Math.hypot(dx, dz);
  const u = ((x - x0) * dx + (z - z0) * dz) / len;
  const v = ((z - z0) * dx - (x - x0) * dz) / len;
  return (
    Math.hypot(Math.max(0, -u, u - len), Math.max(0, -v, v - width)) < 0.30999
  );
}

export function pawnWall(
  id: string,
  x: number,
  z: number,
  y: number,
  h: number,
) {
  if (!surveyed(id)) return false;
  if (id === "bind") {
    // The exposed end of slope 13 rises above the step limit.
    if (
      y + 0.4301 < -1.00626 &&
      y + h > -1.85 &&
      overlaps(
        x,
        z,
        0.87,
        2.58988,
        2,
        0,
        Math.min(1, (-1.00626 - y - 0.4301) / 0.84375),
      )
    )
      return true;
    if (
      y < 10.59 &&
      y + h > 1.94 &&
      overlaps(x, z, 91.62469, -2.21889, 5.25, 0, 6.22045)
    )
      return true;
    if (
      y < 12.58 &&
      y + h > -4.03 &&
      overlaps(x, z, -2.53637, 0.2954, 4.84093, -4.38436, 4.5)
    )
      return true;
  }
  // Foxtrot arch: the low face of 630 and the sloping underside of 631.
  // Keep the opening clear beyond the actual horizontal reach at head height.
  if (
    id === "breeze" &&
    y < 7.35 &&
    y + h > 5.95 &&
    x > 95 &&
    x < 97.73 &&
    z > -14.04 &&
    z < -13
  ) {
    const reach =
      y + h < 7.34573
        ? 96.25001 + (y + h - 5.94198) * 0.4914
        : 96.93981 + Math.min(1.27609, y + h - 7.34573) * 0.365;
    if (overlaps(x, z, 95.27323, -13.72147, reach - 95.27323, 0, 0.40533))
      return true;
  }
  if (id === "breeze" && y + h > 12.16 && y < 25.52)
    return overlaps(x, z, 95.95, -19, 13.25, 0, 17);
  if (id === "pearl") {
    if (
      y + h > 4.78 &&
      y < 29.53 &&
      overlaps(x, z, 87.75057, -21.2495, 12.28894, -4.24054, 12.954)
    )
      return true;
    if (
      y + h > 4 &&
      y < 29.15 &&
      overlaps(x, z, 17.5, -38.0666, 4.11684, 0, 6.394)
    )
      return true;
    if (y + h > 5 && y < 29.13 && overlaps(x, z, 6.5, -59.5, 11.031, 0, 21.5))
      return true;
  }
  return false;
}

function moundAt(x: number, z: number) {
  const u = (x - 36) * 4,
    v = (z + 30) * 4,
    i = Math.floor(u),
    j = Math.floor(v);
  const a = mound[j]?.[i],
    b = mound[j]?.[i + 1],
    c = mound[j + 1]?.[i],
    d = mound[j + 1]?.[i + 1];
  if (a && b && c && d) {
    const l = a + (b - a) * (u - i),
      r = c + (d - c) * (u - i);
    return (l + (r - l) * (v - j)) / 100;
  }
}

export function pawnSurface(id: string, x: number, z: number) {
  // Triad Slope4 between Volumes 5 and 7, inset for the player radius.
  if (
    id === "haven" &&
    x >= 1.31 &&
    x <= 4.69 &&
    z >= -37.08947 &&
    z <= -32.65197
  )
    return 0.99999 + ((z + 37.08947) * 2) / 4.4375;
  // Pitt Slope_For_Volumes16. Stay clear of Box723 and the side edges.
  if (
    id === "pearl" &&
    x >= 75.154 &&
    x <= 80.742 &&
    z >= -20.9399 &&
    z <= -15.041
  )
    return 2.44751 + ((x - 74.84337) * 2.53959) / 6.20951;
  if (id === "lotus") return moundAt(x, z);
  if (
    id === "sunset" &&
    x >= -21.32857 &&
    x <= -17.32857 &&
    z >= -20 &&
    z <= -12
  )
    return 2.00127 + (-17.32857 - x) * 0.5;
  if (id === "bind") {
    const east =
      x >= 2.49 && x <= 3.49 && z >= 1.09 && z <= 3.09
        ? -1.00626 - (x - 2.49) * 0.84375
        : -Infinity;
    const north =
      x >= 0.87 && x <= 2.87 && z >= 2.58988 && z <= 3.58988
        ? -1.00626 - (z - 2.58988) * 0.84375
        : -Infinity;
    if (Number.isFinite(east) || Number.isFinite(north)) {
      // The foot disc reaches the adjacent ramp before its centre crosses
      // the seam. Raise only the portion above the allowed step height.
      const dx = Math.max(0, x - 2.87, 0.87 - x);
      const reach = Math.sqrt(Math.max(0, 0.31 ** 2 - dx ** 2));
      const near = Math.max(2.58988, z - reach);
      const lip =
        dx < 0.31 && near <= Math.min(z + reach, 3.58988)
          ? -1.00626 - (near - 2.58988) * 0.84375 - 0.43
          : -Infinity;
      return Math.max(east, north, lip);
    }
    if (x >= 0.904 && x < 2.49 && z >= 1.256 && z <= 2.599) return -1.0371;
  }
}

export function pawnFloors(
  id: string,
  x: number,
  z: number,
  heights: number[],
) {
  if (!surveyed(id)) return heights;
  if (
    id === "bind" &&
    exitDoor(x, 5, z) &&
    !heights.some((y) => Math.abs(y - 5) < 0.2)
  )
    heights = [...heights, 5];
  // Pitt Box618 is continuous up to Box645. Preserve clearance from Box73.
  if (
    id === "pearl" &&
    x >= 17.85 &&
    x <= 19.75 &&
    z >= -40.5 &&
    z <= -38.38 &&
    !heights.some((y) => Math.abs(y - 5) < 0.43)
  )
    heights = [...heights, 5];
  const top = pawnSurface(id, x, z);
  if (
    (id === "bind" || id === "haven" || id === "pearl") &&
    top !== undefined &&
    !heights.some((y) => Math.abs(y - top) < 0.85)
  )
    heights = [...heights, top];
  return heights
    .map((y) => (top !== undefined && Math.abs(top - y) < 0.85 ? top : y))
    .filter((y) => !pawnWall(id, x, z, y, 2));
}

export function exitDoor(x: number, y: number, z: number) {
  return (
    x >= 87.45 &&
    x <= 90.85 &&
    z >= -25.3 &&
    z <= -24.2 &&
    y >= 4.94 &&
    y <= 5.2
  );
}
