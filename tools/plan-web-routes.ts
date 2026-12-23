import fs from "node:fs";
import { MAPS } from "../src/maps";
import { getPlacement, registerPlacement, agentFloors } from "../src/placement";
import { registerVision } from "../src/vision";
import { mapPovTerrain } from "../src/viewer/pov-movement";
const read = (path: string) => JSON.parse(fs.readFileSync(path, "utf8"));
const out = process.argv[2];
const anchors = read(process.argv[3]);
fs.mkdirSync(out, { recursive: true });
for (const { id } of MAPS) {
  if (process.argv.length > 4 && !process.argv.slice(4).includes(id)) continue;
  const path = "public/maps/" + id + "/";
  if (id !== "ascent") {
    registerPlacement(id, read(path + "placement.json"));
    registerVision(id, read(path + "vision.json"));
  }
  const g = getPlacement(id)!;
  const terrain = mapPovTerrain(id, read(path + "pov-clearance.json"));
  const { step, width, x0, z0 } = g;
  type Point = {
    x: number;
    y: number;
    z: number;
    k: number;
    weight: number;
    dist: number;
    prev?: Point;
  };
  const cells = new Map<number, Point[]>();
  for (const raw of Object.keys(g.cells)) {
    const k = +raw,
      x = x0 + (k % width) * step,
      z = z0 + Math.floor(k / width) * step;
    const list = agentFloors(x, z, id)
      .filter((y) => !terrain.hitsSolid?.(x, z, y, 2))
      .map((y) => ({ x, y, z, k, weight: 0, dist: Infinity }));
    if (list.length) cells.set(k, list);
  }
  const dirs = [
    1,
    -1,
    width,
    -width,
    width + 1,
    width - 1,
    1 - width,
    -1 - width,
  ];
  const close = (k: number, y: number) =>
    cells.get(k)?.some((p) => Math.abs(p.y - y) <= 0.455);
  for (const list of cells.values())
    for (const p of list) {
      for (const r of [1, 2, 3, 4, 5])
        if (dirs.some((d) => !close(p.k + d * r, p.y))) {
          p.weight = [0, 100, 40, 16, 6, 2][r];
          break;
        }
    }
  const points = Array.from(cells.values()).flat();
  const markers = anchors[id].filter((m: any) =>
    / Side Spawn$|^[ABC] Site$/.test(m.name),
  );
  const routes = [];
  for (const start of markers.filter((m: any) => m.name.endsWith("Spawn"))) {
    const score = (p: Point, a: Point) =>
      Math.hypot(p.x - a.x, p.z - a.z) +
      1.3 * Math.abs(p.y - a.y) +
      p.weight * 0.1;
    const roots = points
      .filter(
        (p) =>
          p === cells.get(p.k)!.at(-1) &&
          Math.hypot(p.x - start.best.x, p.z - start.best.z) < 8,
      )
      .sort((a, b) => score(a, start.best) - score(b, start.best));
    if (!roots.length) throw Error(id + " spawn");
    for (const p of points) {
      p.dist = Infinity;
      p.prev = undefined;
    }
    const queue: Point[][] = [];
    for (const p of roots) {
      const cost = Math.round(score(p, start.best) * 150);
      p.dist = cost;
      (queue[cost] ??= []).push(p);
    }
    for (let i = 0; i < queue.length; i++)
      for (const p of queue[i] ?? []) {
        if (p.dist !== i) continue;
        for (const [j, d] of dirs.entries())
          for (const q of cells.get(p.k + d) ?? []) {
            if (Math.abs(q.y - p.y) > 0.455) continue;
            if (
              j >= 4 &&
              (!close(p.k + Math.sign(d) * width, p.y) ||
                !close(p.k + d - Math.sign(d) * width, p.y))
            )
              continue;
            const cost =
              i +
              (j >= 4 ? 14 : 10) +
              q.weight +
              Math.round(Math.abs(p.y - q.y) * 12);
            if (cost >= q.dist) continue;
            q.dist = cost;
            q.prev = p;
            (queue[cost] ??= []).push(q);
          }
      }
    for (const end of markers.filter((m: any) => m.name.endsWith(" Site"))) {
      const goal = points
        .filter((p) => Number.isFinite(p.dist))
        .reduce((a, b) => (score(a, end.best) < score(b, end.best) ? a : b));
      const track: number[][] = [];
      for (let p: Point | undefined = goal; p; p = p.prev)
        track.push([p.x, p.y, p.z]);
      track.reverse();
      const tag = start.name[0] + end.name[0];
      const gap = Math.hypot(end.best.x - goal.x, end.best.z - goal.z);
      console.log(
        id,
        tag,
        track.length,
        gap.toFixed(2),
        track[0],
        track.at(-1),
      );
      routes.push({ tag, from: start.name, to: end.name, gap, track });
    }
  }
  fs.writeFileSync(out + "/" + id + ".json", JSON.stringify(routes));
}
