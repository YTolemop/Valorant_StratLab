import fs from "node:fs";
import { registerPlacement } from "../src/placement";
import { registerVision } from "../src/vision";
import {
  mapPovTerrain,
  advancePovMotion,
  startPovMotion,
} from "../src/viewer/pov-movement";
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const folder = process.argv[2];
for (const file of fs.readdirSync(folder).filter((s) => s.endsWith(".json"))) {
  const id = file.split(".")[0],
    base = "public/maps/" + id + "/";
  if (id !== "ascent") {
    registerPlacement(id, read(base + "placement.json"));
    registerVision(id, read(base + "vision.json"));
  }
  const terrain = mapPovTerrain(id, read(base + "pov-clearance.json"));
  function trial(track: number[][], ahead: number, ticks: number) {
    const [x, y, z] = track[0];
    const state = startPovMotion({ x, y, z });
    let i = 0,
      peak = 0,
      noProgress = 0;
    for (let n = 0; n < 4000; n++) {
      const { x, y, z } = state.feet;
      const dist = ([a, b, d]: number[]) =>
        Math.hypot(a - x, d - z, (b - y) * 0.65);
      for (let k = Math.max(0, i - 3); k < Math.min(track.length, i + 18); k++)
        if (dist(track[k]) < dist(track[i])) i = k;
      if (
        i >= track.length - 7 &&
        dist(track.at(-1)!) < 1.05 &&
        Math.abs(y - track.at(-1)![1]) < 0.45
      )
        return null;
      if (i > peak) {
        peak = i;
        noProgress = 0;
      }
      noProgress += ticks;
      if (noProgress > 480 || dist(track[i]) > 3) break;
      let j = i;
      while (
        j < track.length - 1 &&
        j < i + 12 &&
        Math.hypot(track[j][0] - x, track[j][2] - z) < ahead
      )
        j++;
      const [tx, , tz] = track[j];
      const yaw = -Math.PI / 2 - Math.atan2(tz - z, tx - x);
      for (let k = 0; k < ticks; k++)
        advancePovMotion(
          state,
          { forward: 1, right: 0, crouch: false, jump: false, walk: true },
          yaw,
          terrain,
        );
    }
    return { i, feet: state.feet, target: track[i] };
  }
  for (const r of read(folder + "/" + file)) {
    const options = [2.65, 2.1, 1.65, 1.3, 1, 3.1].map((ahead) => ({
      ahead,
      fail: [30, 14]
        .flatMap((t) => [
          trial(r.track, ahead, t),
          trial([...r.track].reverse(), ahead, t),
        ])
        .filter(Boolean),
    }));
    const best = options
      .slice()
      .sort((a, b) => a.fail.length - b.fail.length)[0];
    console.log(
      id,
      r.tag,
      options[0].fail.length,
      best.ahead,
      best.fail.length,
      JSON.stringify(best.fail[0] ?? null),
    );
  }
}
