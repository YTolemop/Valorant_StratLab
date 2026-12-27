import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert";
import { MAPS } from "../src/maps";
import { headingToYaw } from "../src/domain";
import { registerPlacement } from "../src/placement";
import { registerVision } from "../src/vision";
import { footprintAt } from "../src/viewer/footprint";
import {
  advancePovMotion,
  mapPovTerrain,
  startPovMotion,
} from "../src/viewer/pov-movement";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const input = { forward: 1, right: 0, walk: true, crouch: false, jump: false };
const results = [];
for (const { id } of MAPS) {
  const base = "public/maps/" + id;
  if (id !== "ascent") {
    registerPlacement(id, read(base + "/placement.json"));
    registerVision(id, read(base + "/vision.json"));
  }
  const path = base + "/pov-clearance.json";
  const terrain = mapPovTerrain(id, existsSync(path) ? read(path) : undefined);
  const footprint = footprintAt(id);
  for (const group of ["point-fix", "label-review"]) {
    const dir = "work/" + group + "/";
    const anchors = read(dir + "anchors.json")[id];
    const source = read(dir + id + "-usd.json");
    const saved = read(dir + id + "-walk.json");
    for (const [i, a] of anchors.entries())
      for (let j = 0; j < 8; j++) {
        const previous = saved[i].routes[j];
        if (previous.pass === source[i].capsule[j]) continue;
        const p = a.best,
          yaw = headingToYaw(j * 45),
          angle = (j * Math.PI) / 4;
        // Counterfactuals apply only to this diagnostic replay, never to published terrain.
        const excluded = new Set(read(dir + id + "-excluded.json")[i]);
        const volumes = new Set(read(dir + id + "-volumes.json")[i]);
        const field = !previous.pass ? read(dir + id + "-field.json")[i] : [];
        function run(mask: number) {
          const state = startPovMotion(p);
          const test = { ...terrain };
          if (mask === 16)
            test.floors = (x, z, crouch) => {
              const existing = terrain.floors(x, z, crouch);
              const ix = Math.round(x * 20) - Math.round(p.x * 20) + 30;
              const iz = Math.round(z * 20) - Math.round(p.z * 20) + 30;
              const index = iz * 61 + ix;
              const h = field[index];
              if (
                ix < 0 ||
                ix > 60 ||
                iz < 0 ||
                iz > 60 ||
                !excluded.has(index) ||
                volumes.has(index) ||
                typeof h !== "number" ||
                Math.abs(h / 100 - p.y) > 0.43 ||
                terrain.hitsWall(x, z, h / 100, 2) ||
                terrain.hitsSolid?.(x, z, h / 100, 2) ||
                existing.some((v) => Math.abs(v - h / 100) < 0.44)
              )
                return existing;
              return [...existing, h / 100];
            };
          if (mask & 1) test.hitsWall = () => false;
          if (mask & 2) test.hitsSolid = () => false;
          if (mask & 4) test.floors = () => [p.y];
          if (mask & 8) test.contactFloors = () => [];
          let forward = 0,
            lateral = 0;
          const path = [];
          for (let tick = 0; tick < 60 && forward < 1; tick++) {
            advancePovMotion(state, input, yaw, test);
            const { x, y, z } = state.feet;
            path.push([x, y, z]);
            forward = (x - p.x) * Math.cos(angle) + (z - p.z) * Math.sin(angle);
            lateral = Math.max(
              lateral,
              Math.abs(
                (x - p.x) * Math.sin(angle) - (z - p.z) * Math.cos(angle),
              ),
            );
          }
          const pass = forward >= 1 && lateral <= 0.15 && state.grounded;
          if (!mask)
            deepStrictEqual(
              { path, forward, lateral, grounded: state.grounded, pass },
              previous,
            );
          return { pass, forward, lateral };
        }
        const live = run(0);
        const variants: number[] = [];
        if (!live.pass || live.lateral > 0.001) {
          for (let mask = 1; mask < 16; mask++) {
            const r = run(mask);
            if (
              r.pass &&
              (!live.pass || r.lateral <= 0.001) &&
              !variants.some((v) => (mask & v) === v)
            )
              variants.push(mask);
          }
        }
        const probe = [];
        const restored = live.pass ? undefined : run(16);
        if (!live.pass)
          for (let m = 0; m <= 40; m++) {
            const x = p.x + (Math.cos(angle) * m) / 40,
              z = p.z + (Math.sin(angle) * m) / 40;
            const cell =
              1860 +
              Math.round((m * Math.cos(angle)) / 2) +
              61 * Math.round((m * Math.sin(angle)) / 2);
            probe.push({
              excluded: excluded.has(cell),
              volume: volumes.has(cell),
              cm: m * 2.5,
              floors: terrain.floors(x, z),
              contact: terrain.contactFloors?.(x, z),
              solid: terrain.hitsSolid?.(x, z, p.y, 2),
              wall: terrain.hitsWall(x, z, p.y, 2),
              edge: footprint(x, z, p.y),
            });
          }
        results.push({
          id,
          group,
          i,
          j,
          name: a.name,
          variants,
          probe,
          restored,
        });
        if (!live.pass) console.log(id, a.name, j * 45, restored);
      }
  }
}
mkdirSync("work/direction-audit", { recursive: true });
writeFileSync("work/direction-audit/motion.json", JSON.stringify(results));
console.log("Verified", results.length, "motion paths");
