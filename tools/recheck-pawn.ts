import { readFileSync, writeFileSync } from "node:fs";
import { registerPlacement, agentGround } from "../src/placement";
import { registerVision } from "../src/vision";
import {
  mapPovTerrain,
  advancePovMotion,
  startPovMotion,
} from "../src/viewer/pov-movement";
import { headingToYaw } from "../src/domain";
import { MAPS } from "../src/maps";
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const audit = read("work/direction-audit/motion.json");
const out = [];
const changes = [];
let count = 0;
for (const { id } of MAPS) {
  const file = (n: string) => read("public/maps/" + id + "/" + n + ".json");
  if (id !== "ascent") {
    registerPlacement(id, file("placement"));
    registerVision(id, file("vision"));
  }
  const terrain = mapPovTerrain(id, file("pov-clearance"));
  for (const group of ["point-fix", "label-review"]) {
    const original = read("work/" + group + "/anchors.json")[id];
    const candidate = read(
      "work/pawn-review/" +
        (group === "point-fix" ? "new-original" : "new-labels") +
        ".json",
    )[id];
    const old = read("work/" + group + "/" + id + "-walk.json");
    for (const [i, a] of original.entries()) {
      const { x, y, z } = a.best;
      const ground = agentGround(x, z, y, null, id);
      const invalid = ground === null || terrain.hitsSolid?.(x, z, ground, 2);
      const feet = invalid ? candidate[i].best : { x, y: ground, z };
      if (
        !feet ||
        !terrain
          .floors(feet.x, feet.z)
          .some((h) => Math.abs(h - feet.y) < 0.026) ||
        terrain.hitsSolid?.(feet.x, feet.z, feet.y, 2)
      )
        throw Error(id + "/" + a.name + " invalid replacement");
      for (let j = 0; j < 8; j++) {
        const s = startPovMotion(feet);
        const path = [[feet.x, feet.y, feet.z]];
        const angle = (j * Math.PI) / 4;
        let forward = 0,
          lateral = 0,
          portal = false;
        for (let tick = 0; tick < 60 && forward < 1; tick++) {
          const last = { ...s.feet };
          advancePovMotion(
            s,
            { forward: 1, right: 0, walk: true, crouch: false, jump: false },
            headingToYaw(j * 45),
            terrain,
          );
          const p = s.feet;
          path.push([p.x, p.y, p.z]);
          if (Math.hypot(p.x - last.x, p.z - last.z) > 1) {
            portal = true;
            break;
          }
          forward =
            (p.x - feet.x) * Math.cos(angle) + (p.z - feet.z) * Math.sin(angle);
          lateral = Math.max(
            lateral,
            Math.abs(
              (p.x - feet.x) * Math.sin(angle) -
                (p.z - feet.z) * Math.cos(angle),
            ),
          );
        }
        const pass = !portal && forward >= 1 && lateral <= 0.15 && s.grounded;
        count++;
        const record = {
          id,
          name: a.name,
          group,
          i,
          j,
          invalid: !!invalid,
          feet,
          pass,
          portal,
          forward,
          lateral,
          path,
        };
        if (
          audit.some(
            (r: any) =>
              r.id === id &&
              r.group === group &&
              r.i === i &&
              r.j === j &&
              !(id === "ascent" && r.name === "Mid Courtyard" && j === 6),
          )
        )
          out.push(record);
        if (old[i].routes[j].pass !== pass || invalid || portal)
          changes.push(record);
      }
    }
  }
}
if (count !== 4800) throw Error(String(count));
if (out.length !== 179) throw Error(String(out.length));
writeFileSync("work/pawn-review/after.json", JSON.stringify(out));
writeFileSync("work/pawn-review/changes.json", JSON.stringify(changes));
console.log("4800 directions checked", out.length, changes.length);
