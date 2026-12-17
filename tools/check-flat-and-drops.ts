import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { headingToYaw } from "../src/domain";
import { getPlacement, registerPlacement } from "../src/placement";
import { MAPS } from "../src/maps";
import { registerVision } from "../src/vision";
import {
  advancePovMotion,
  mapPovTerrain,
  POV_MOTION as M,
  startPovMotion,
} from "../src/viewer/pov-movement";
const [folder, ...ids] = process.argv.slice(2);
if (!folder) throw Error("usage: output-directory [map-id ...]");
if (ids.some((id) => !MAPS.some((m) => m.id === id)))
  throw Error("Unknown map ID");
mkdirSync(folder, { recursive: true });
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const dirs = Array.from({ length: 8 }, (_, i) => ({
  dx: Math.round(Math.cos((i * Math.PI) / 4)),
  dz: Math.round(Math.sin((i * Math.PI) / 4)),
  yaw: headingToYaw(i * 45),
  heading: i * 45,
}));
for (const { id, revision } of MAPS) {
  if (ids.length && !ids.includes(id)) continue;
  const dir = join("public", "maps", id);
  const clearance = read(join(dir, "pov-clearance.json"));
  if (clearance.revision !== revision)
    throw Error("Clearance revision mismatch: " + id);
  if (id !== "ascent") {
    registerPlacement(id, read(join(dir, "placement.json")));
    registerVision(id, read(join(dir, "vision.json")));
  }
  const g = getPlacement(id)!;
  const terrain = mapPovTerrain(id, clearance);
  const stats = {
    id,
    flat: 0,
    stuck: 0,
    drop: 0,
    landed: 0,
    invalid: 0,
    maxDrop: 0,
  };
  const suspect: any[] = [];
  let k = 0;
  for (const key in g.cells) {
    if (++k % 11) continue;
    const x = g.x0 + (+key % g.width) * g.step,
      z = g.z0 + Math.floor(+key / g.width) * g.step;
    for (const y of terrain.floors(x, z)) {
      const d = dirs[(Math.imul(+key, 2654435761) >>> 24) % 8],
        r = Math.hypot(d.dx, d.dz);
      const free = (a: number, b: number, h: number) =>
        !terrain.hitsSolid?.(a, b, h, 2) && !terrain.hitsWall(a, b, h, 2);
      const flat = [0, 0.25, 0.5, 0.75, 1].every((f) => {
        const a = x + d.dx * f * g.step,
          b = z + d.dz * f * g.step;
        return (
          free(a, b, y) &&
          terrain.floors(a, b).some((h) => Math.abs(h - y) <= 0.02)
        );
      });
      let s = startPovMotion({ x, y, z });
      s.vx = (M.runSpeed * d.dx) / r;
      s.vz = (M.runSpeed * d.dz) / r;
      const n = Math.ceil((g.step * r) / M.tick / M.runSpeed);
      for (let j = 0; j < n + 400; j++) {
        advancePovMotion(
          s,
          {
            forward: +(j < n),
            right: 0,
            crouch: false,
            jump: false,
            walk: false,
          },
          d.yaw,
          terrain,
        );
        if (j === n - 1 && flat) {
          stats.flat++;
          if (Math.hypot(s.feet.x - x, s.feet.z - z) < g.step * r - 0.005) {
            stats.stuck++;
            suspect.push([x, y, z, d.heading, s.feet.x, s.feet.z]);
          }
        }
        if (j >= n && s.grounded && Math.hypot(s.vx, s.vz) < 1e-6) break;
      }
      const p = s.feet;
      if (!s.grounded || !Number.isFinite(p.x + p.y + p.z)) stats.invalid++;
      if (y - p.y > 3.5) {
        if (y - p.y > 10) suspect.push([x, y, z, d.heading, p.x, p.y, p.z]);
        stats.drop++;
        stats.maxDrop = Math.max(stats.maxDrop, y - p.y);
        if (
          s.grounded &&
          [
            ...terrain.floors(p.x, p.z),
            ...(terrain.contactFloors?.(p.x, p.z) ?? []),
          ].some((v) => Math.abs(v - p.y) < 0.026)
        )
          stats.landed++;
      }
    }
  }
  writeFileSync(join(folder, id + ".json"), JSON.stringify({ stats, suspect }));
  console.log(
    stats.id,
    stats.flat,
    stats.stuck,
    stats.drop,
    stats.landed,
    stats.invalid,
    stats.maxDrop,
  );
}
