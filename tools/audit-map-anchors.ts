import fs from "node:fs";
import { MAPS } from "../src/maps";
import { registerPlacement, getPlacement, agentFloors } from "../src/placement";
import { toMap, toWorld } from "../src/domain";
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const labels = read("src/map-label-positions.json");
const results: any = {};
for (const m of MAPS) {
  const id = m.id,
    ref = read(
      "work/map-extraction/map-verification/" + id + "/reference.json",
    ).en;
  if (id !== "ascent")
    registerPlacement(id, read("public/maps/" + id + "/placement.json"));
  const g = getPlacement(id)!;
  const callouts = m.callouts ?? read("src/ascent-callouts.json");
  if (callouts.length !== ref.callouts.length)
    throw Error("Callout count mismatch on " + id);
  const points = callouts.map((c: any, index: number) => {
    const x = c.x / 100,
      z = c.y / 100,
      y = c.z / 100;
    const source = ref.callouts[index];
    const name = [source.superRegionName, source.regionName]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (name !== c.en) throw Error(id + " callout mismatch at " + index);
    const l = source.location;
    const delta = Math.hypot(c.x - l.x, c.y - l.y, c.z - l.z) / 100;
    const uv = toMap(x, z, id),
      world = toWorld(uv.u, uv.v, id);
    const err = Math.hypot(
      uv.u - (c.y * ref.xMultiplier + ref.xScalarToAdd),
      uv.v - (c.x * ref.yMultiplier + ref.yScalarToAdd),
    );
    // Some raw callouts are outside playable space. Check the board label as
    // a second reference, without changing the game's raw projection.
    const [labelX, labelZ] = labels[id]?.[c.en] ?? [c.x, c.y];
    const display = toMap(labelX / 100, labelZ / 100, id);
    const spawn = id === "summit" && c.en === "Attacker Side Spawn";
    const ax = spawn ? labelX / 100 : x,
      az = spawn ? labelZ / 100 : z;
    let best: any = null,
      cost = Infinity;
    for (let r = 0; r < 48 && r * g.step < cost + g.step; r++)
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const a = g.x0 + (Math.round((ax - g.x0) / g.step) + i) * g.step,
            b = g.z0 + (Math.round((az - g.z0) / g.step) + j) * g.step;
          for (const h of agentFloors(a, b, id)) {
            const score = Math.hypot(ax - a, az - b) + Math.abs(y - h) * 0.5;
            if (score >= cost) continue;
            if (
              [-1, 0, 1].every((dx) =>
                [-1, 0, 1].every((dz) =>
                  agentFloors(a + dx * g.step, b + dz * g.step, id).some(
                    (t) => Math.abs(h - t) < 0.09,
                  ),
                ),
              )
            ) {
              best = { x: a, y: h, z: b };
              cost = score;
            }
          }
        }
    return {
      name: c.en,
      uv,
      display,
      anchor: spawn ? "board-label" : "raw",
      delta,
      err,
      roundTrip: Math.hypot(world.x - x, world.z - z),
      best,
      cost,
    };
  });
  results[id] = points;
  if (
    points.some(
      (p: any) =>
        !p.best || !(p.delta < 1e-6 && p.err < 1e-9 && p.roundTrip < 1e-9),
    )
  )
    process.exitCode = 1;
  console.log(
    id,
    points.length,
    ...["delta", "err", "roundTrip", "cost"].map((k) =>
      Math.max(...points.map((p: any) => p[k])),
    ),
  );
}
fs.writeFileSync(process.argv[2], JSON.stringify(results, null, 2));
