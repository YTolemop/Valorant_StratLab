import corrections from "./footprint-corrections.json";
import { mapDefinition } from "../maps";

// Each run is [Z, first X, last X, floor cm, kind] on the 5 cm USD grid.
// 0 clears a coarse airborne slice, 1 blocks a footprint, 2 fills a floor edge,
// 3 refines the height of a pre-existing tread.
const data: Record<
  string,
  { revision: string; runs: number[][]; detail?: number[][] }
> = corrections;
export function footprintAt(mapId: string) {
  const rows = new Map<number, number[][]>();
  // At the sign and the rock, a 5 cm cell straddles the collision edge.
  // Detailed samples only add solid contact on the surveyed storey.
  const detail = new Map<number, number[][]>();
  const map = Object.hasOwn(data, mapId) ? data[mapId] : undefined;
  if (map && map.revision === mapDefinition(mapId).revision) {
    for (const run of map.detail ?? []) {
      const row = detail.get(run[0]) ?? [];
      row.push(run);
      detail.set(run[0], row);
    }
    for (const run of map.runs) {
      const row = rows.get(run[0]) ?? [];
      row.push(run);
      rows.set(run[0], row);
    }
  }
  return (x: number, z: number, y?: number) => {
    if (detail.size && y !== undefined) {
      const cx = Math.round(x * 100);
      const solid = detail
        .get(Math.round(z * 100))
        ?.find(
          (r) => cx >= r[1] && cx <= r[2] && Math.abs(r[3] - y * 100) <= 4.01,
        );
      if (solid) return solid;
    }
    const row = rows.get(Math.round(z * 20));
    if (!row) return;
    const ix = Math.round(x * 20);
    return row.find(
      (r) =>
        ix >= r[1] &&
        ix <= r[2] &&
        (y === undefined ? r[4] >= 2 : Math.abs(r[3] - y * 100) <= 4.01),
    );
  };
}
