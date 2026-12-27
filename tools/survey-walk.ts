import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { MAPS } from "../src/maps";
import { headingToYaw } from "../src/domain";
import { registerPlacement, agentFloors } from "../src/placement";
import { registerVision } from "../src/vision";
import {
  advancePovMotion,
  mapPovTerrain,
  startPovMotion,
} from "../src/viewer/pov-movement";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const dir = process.env.STRATLAB_SURVEY_DIR ?? "work/point-fix";
const anchors = read(dir + "/anchors.json");
const input = { forward: 1, right: 0, walk: true, crouch: false, jump: false };
for (const { id } of MAPS) {
  const base = "public/maps/" + id;
  if (id !== "ascent") {
    registerPlacement(id, read(base + "/placement.json"));
    registerVision(id, read(base + "/vision.json"));
  }
  const path = base + "/pov-clearance.json";
  const terrain = mapPovTerrain(id, existsSync(path) ? read(path) : undefined);
  const ref = read(
    "work/map-extraction/map-verification/" + id + "/reference.json",
  );
  const data = ref.en.callouts.map(({ location }: any, i: number) => {
    const p = anchors[id][i].best;
    const { x, y, z } = p;
    const raw = {
      x: location.x / 100,
      y: location.z / 100,
      z: location.y / 100,
    };
    const routes = Array.from({ length: 8 }, (_, j) => {
      const yaw = headingToYaw(j * 45),
        a = (j * Math.PI) / 4;
      const state = startPovMotion(p);
      const path: number[][] = [];
      let forward = 0,
        lateral = 0;
      for (let tick = 0; tick < 60 && forward < 1; tick++) {
        advancePovMotion(state, input, yaw, terrain);
        const dx = state.feet.x - x,
          dz = state.feet.z - z;
        path.push([state.feet.x, state.feet.y, state.feet.z]);
        forward = dx * Math.cos(a) + dz * Math.sin(a);
        lateral = Math.max(
          lateral,
          Math.abs(dx * Math.sin(a) - dz * Math.cos(a)),
        );
      }
      return {
        path,
        forward,
        lateral,
        grounded: state.grounded,
        pass: forward >= 1 && lateral <= 0.15 && state.grounded,
      };
    });
    const zh = ref.zhTW.callouts[i];
    return {
      raw,
      zh: [zh.superRegionName, zh.regionName].filter(Boolean).join(" "),
      offset: Math.hypot(raw.x - x, raw.z - z),
      dy: y - raw.y,
      rawFloors: agentFloors(raw.x, raw.z, id),
      checks: {
        floor: terrain.floors(x, z).some((h) => Math.abs(h - y) < 0.026),
        wall: !terrain.hitsWall(x, z, y, 2),
        solid: !terrain.hitsSolid?.(x, z, y, 2),
        clearance: (terrain.ceiling?.(x, z, y) ?? Infinity) >= y + 2,
      },
      routes,
    };
  });
  const checked = data.map((r: any) => ({
    ...r,
    standing: Object.values(r.checks).every(Boolean),
  }));
  writeFileSync(dir + "/" + id + "-walk.json", JSON.stringify(checked));
  console.log(
    id,
    data.length,
    checked.filter((r: any) => !r.standing).map((r: any) => r.checks),
  );
}
