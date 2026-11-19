import grid from "./ascent-surfaces.json";
const cells = grid.cells as Record<string, number[]>;
/** Conservative body clearance grid derived from the visible Ascent mesh, not game collision. */
export function agentFloors(x: number, z: number): number[] {
  const fx = (x - grid.x0) / grid.step,
    fz = (z - grid.z0) / grid.step;
  const ix = Math.floor(fx),
    iz = Math.floor(fz);
  if (ix < 0 || iz < 0 || ix + 1 >= grid.width || iz + 1 >= grid.depth)
    return [];
  const corners = [
    [ix, iz],
    [ix + 1, iz],
    [ix, iz + 1],
    [ix + 1, iz + 1],
  ].map(([a, b]) =>
    (cells[String(b * grid.width + a)] ?? []).map((y) => y / 100),
  );
  if (corners.some((a) => !a.length)) return [];
  const ys: number[] = [];
  for (const y of corners[0]) {
    const near = corners.map((a) =>
      a.reduce((best, h) => (Math.abs(h - y) < Math.abs(best - y) ? h : best)),
    );
    if (near.some((h) => Math.abs(h - y) > 0.6)) continue;
    const tx = fx - ix,
      tz = fz - iz;
    const height =
      near[0] * (1 - tx) * (1 - tz) +
      near[1] * tx * (1 - tz) +
      near[2] * (1 - tx) * tz +
      near[3] * tx * tz;
    if (!ys.some((a) => Math.abs(a - height) < 0.15))
      ys.push(Math.round(height * 1000) / 1000);
  }
  return ys.sort((a, b) => a - b);
}
export function agentGround(
  x: number,
  z: number,
  preferred: number | null = null,
): number | null {
  const floors = agentFloors(x, z);
  if (!floors.length) return null;
  const reference = preferred ?? 4;
  const ground = floors.reduce((best, y) =>
    Math.abs(y - reference) < Math.abs(best - reference) ? y : best,
  );
  // A 2D floor placement must not silently teleport someone onto a tall building roof.
  return Math.abs(ground - reference) <= 5 ? ground : null;
}
