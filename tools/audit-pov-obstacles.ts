import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyCommands,
  createBlankBoard,
  headingToYaw,
  toMap,
} from "../src/domain";
import { ASCENT, MAPS } from "../src/maps";
import { agentGround, getPlacement, registerPlacement } from "../src/placement";
import {
  advancePovMotion,
  mapPovTerrain,
  startPovMotion,
} from "../src/viewer/pov-movement";

type Layers = Record<string, number[]>;
type Survey = { mapId: string; revision: string; props: Layers; roof: Layers };
const [surveyFolder, output] = process.argv.slice(2);
assert(
  surveyFolder && output,
  "Pass the geometry-survey directory and the verification report path.",
);
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const neutral = {
  forward: 0,
  right: 0,
  walk: false,
  crouch: false,
  jump: false,
};
const yaw = headingToYaw(0);
const near = (height: number | null, y: number) =>
  height !== null && Math.abs(height - y) <= 0.120001;
const offsets = [-0.5, -0.375, -0.25, -0.125, 0, 0.125, 0.25, 0.375, 0.5];
const reports = [];

for (const map of MAPS) {
  const survey: Survey = read(join(surveyFolder, map.id + ".json"));
  assert(survey.mapId === map.id && survey.revision === map.revision, map.id);
  const path = `public/maps/${map.id}`;
  if (map.id !== ASCENT.id)
    registerPlacement(map.id, read(path + "/placement.json"));
  const clearance = read(path + "/pov-clearance.json");
  assert.equal(clearance.revision, map.revision);
  const terrain = mapPovTerrain(map.id, clearance);
  const { step, width, x0, z0 } = getPlacement(map.id)!;
  const board = createBlankBoard(map.id);
  const marks: { kind: string; x: number; y: number; z: number }[] = [];
  let obstacleLayers = 0;
  let roofLayers = 0;
  let suitableForBrowser = 0;
  let browserPoint:
    { x: number; y: number; z: number; score: number } | undefined;
  const coordinates = (cell: string) => ({
    x: x0 + (Number(cell) % width) * step,
    z: z0 + Math.floor(Number(cell) / width) * step,
  });
  const placement = (x: number, y: number, z: number) => ({
    type: "add" as const,
    object: {
      id: "audit",
      kind: "agent" as const,
      team: "attack" as const,
      agentKey: "Jett",
      ...toMap(x, z, map.id),
      heading: 0,
      surfaceY: y,
      eyeHeight: 1.62,
      label: "",
    },
  });

  for (const [cell, heights] of Object.entries(survey.props)) {
    const { x, z } = coordinates(cell);
    for (const cm of heights) {
      obstacleLayers++;
      const y = cm / 100;
      const standing = terrain.floors(x, z).find((h) => near(h, y));
      const ground = agentGround(x, z, y, null, map.id);
      if (standing === undefined || !near(ground, y)) {
        marks.push({ kind: "obstacle-placement", x, y, z });
        continue;
      }
      const state = startPovMotion({ x, y: standing + 0.16, z });
      state.grounded = false;
      state.lastStanding.y = standing;
      for (let tick = 0; tick < 24; tick++)
        advancePovMotion(state, neutral, yaw, terrain);
      if (!state.grounded || !near(state.feet.y, y))
        marks.push({ kind: "obstacle-landing", x, y, z });

      const automatic = agentGround(x, z, null, null, map.id);
      const sameLevel = (dx: number, dz: number) =>
        near(agentGround(x + dx, z + dz, null, null, map.id), y);
      if (
        near(automatic, y) &&
        offsets.every((dx) => offsets.every((dz) => sameLevel(dx, dz)))
      ) {
        suitableForBrowser++;
        const lower = terrain.floors(x, z).filter((h) => h < y - 0.16);
        const score = lower.length ? y - Math.max(...lower) : 0;
        if (!browserPoint || score > browserPoint.score)
          browserPoint = { x, y, z, score };
      }
    }
  }
  for (const [cell, heights] of Object.entries(survey.roof)) {
    const { x, z } = coordinates(cell);
    for (const cm of heights) {
      roofLayers++;
      const y = cm / 100;
      if (
        agentGround(x, z, y, null, map.id) !== null ||
        terrain.floors(x, z, true).some((h) => near(h, y))
      ) {
        marks.push({ kind: "roof-placement", x, y, z });
        continue;
      }
      const state = startPovMotion({ x, y: y + 0.18, z });
      state.lastStanding.y = y - 2;
      state.grounded = false;
      state.crouch = 1;
      for (let tick = 0; tick < 24; tick++) {
        advancePovMotion(state, { ...neutral, crouch: true }, yaw, terrain);
        if (state.grounded && near(state.feet.y, y)) {
          marks.push({ kind: "crouched-roof-landing", x, y, z });
          break;
        }
      }
    }
  }
  if (browserPoint) {
    const { x, y, z } = browserPoint;
    const [placed] = applyCommands(board, [placement(x, y, z)]).objects;
    assert(placed.kind === "agent" && near(placed.surfaceY, y), map.id);
  }
  const firstRoof = Object.entries(survey.roof)[0];
  if (firstRoof) {
    const { x, z } = coordinates(firstRoof[0]);
    assert.throws(
      () => applyCommands(board, [placement(x, firstRoof[1][0] / 100, z)]),
      /無法站立/,
      map.id,
    );
  }
  reports.push({
    map: map.id,
    obstacleLayers,
    roofLayers,
    suitableForBrowser,
    browserPoint,
    marks,
  });
  console.log(map.id, {
    obstacleLayers,
    roofLayers,
    suitableForBrowser,
    marks: marks.length,
  });
}

writeFileSync(output, JSON.stringify(reports));
if (reports.some((report) => report.marks.length)) process.exitCode = 1;
