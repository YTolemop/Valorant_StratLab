/** Bake only sub-cell differences against the standing grid, never route outcomes. */
import { readFileSync, writeFileSync } from "node:fs";
import { MAPS } from "../src/maps";
import {
  agentFloors,
  registerPlacement,
  isRoofSupport,
} from "../src/placement";
import { movementHitsWall, registerVision } from "../src/vision";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const dir = process.env.STRATLAB_SURVEY_DIR ?? "work/point-fix";
const surveys = [dir, "work/label-review"].map((folder) => ({
  folder,
  anchors: read(folder + "/anchors.json"),
}));
const result: Record<
  string,
  { revision: string; runs: number[][]; detail?: number[][] }
> = {};
for (const { id, revision } of MAPS) {
  if (id !== "ascent") {
    registerPlacement(id, read("public/maps/" + id + "/placement.json"));
    registerVision(id, read("public/maps/" + id + "/vision.json"));
  }
  const runs: number[][] = [];
  const seen = new Set<string>();
  for (const { folder, anchors } of surveys) {
    const file = folder + "/" + id + "-field.json";
    const excluded: number[][] = read(folder + "/" + id + "-excluded.json");
    const levels: Record<string, number>[] = read(
      folder + "/" + id + "-levels.json",
    );
    const fields: (number | string | null)[][] = read(file);
    fields.forEach((field, i) => {
      const p = anchors[id][i].best;
      if (field.length !== 61 * 61) throw Error(id);
      // Follow contiguous, measured support from the interior. Never infer a
      // surface on the far side of a wall, a missing sample or a large step.
      const banned = new Set(excluded[i]);
      const reached = new Set<number>();
      if (!banned.has(1860) && typeof field[1860] === "number")
        reached.add(1860);
      for (const cell of reached) {
        for (const next of [cell - 61, cell + 61, cell - 1, cell + 1]) {
          if (banned.has(next) || Math.abs((next % 61) - (cell % 61)) > 1)
            continue;
          if (
            typeof field[next] === "number" &&
            Math.abs(Number(field[cell]) - Number(field[next])) <= 8
          )
            reached.add(next);
        }
      }
      field.forEach((v, index) => {
        if (v === null) return;
        const ix = Math.round(p.x * 20) + (index % 61) - 30;
        const iz = Math.round(p.z * 20) + Math.floor(index / 61) - 30;
        const x = ix / 20,
          z = iz / 20;
        const floors = agentFloors(x, z, id);
        const record = (y: number, kind: number) => {
          const cm = Math.round(y * 100);
          const key = [ix, iz, cm, kind].join("/");
          if (seen.has(key)) return;
          seen.add(key);
          const prev = runs.at(-1);
          if (
            prev &&
            prev[0] === iz &&
            prev[2] + 1 === ix &&
            prev[3] === cm &&
            prev[4] === kind
          )
            prev[2] = ix;
          else runs.push([iz, ix, ix, cm, kind]);
        };
        if (typeof v === "number") {
          if (!reached.has(index)) return;
          const y = v / 100;
          if (floors.some((f) => Math.abs(f - y) <= 0.04)) {
            if (movementHitsWall(x, z, y, 2, id)) record(y, 0);
          } else if (
            !floors.some((f) => Math.abs(f - y) < 0.44) &&
            !isRoofSupport(x, z, y, id)
          ) {
            // The vision slices are conservative at wall edges. A connected
            // standing sample has already passed the eight-direction capsule,
            // headroom, authored volume and minimap checks.
            const adjacent = [
              [0.25, 0],
              [-0.25, 0],
              [0, 0.25],
              [0, -0.25],
            ].some(([dx, dz]) =>
              agentFloors(x + dx, z + dz, id).some(
                (f) => Math.abs(f - y) <= 0.08,
              ),
            );
            if (adjacent || !movementHitsWall(x, z, y, 2, id)) record(y, 2);
          }
        } else {
          const cm = levels[i][index];
          if (!Number.isFinite(cm)) throw Error(id + " missing wall level");
          record(cm / 100, 1);
        }
      });
    });
  }
  const detail = ["pearl", "bind"].includes(id)
    ? read("work/route-review/" + id + "-detail.json")
    : undefined;
  if (id === "bind") runs.unshift(...read("work/route-review/bind-treads.json"));
  result[id] = { revision, runs, detail };
  console.log(id, runs.length);
}
writeFileSync(
  "src/viewer/footprint-corrections.json",
  JSON.stringify(result) + "\n",
);
