import { it, expect } from "vitest";
import {
  agentFloors,
  agentGround,
  correctPlacementGrid,
  registerPlacement,
} from "../src/placement";
import { applyCommands, createDemo, toMap, type Agent } from "../src/domain";
import callouts from "../src/ascent-callouts.json";
it("restores grass-blended paving without discarding existing upper surfaces", () => {
  for (const [mapId, x0, z0, floor] of [
    ["haven", 16, -26.5, 300],
    ["haven", -11.25, -47.75, 102],
    ["haven", 2.25, -78, 100],
    ["lotus", 62.25, 56, 300],
    ["fracture", 104.75, -39.25, 500],
    ["fracture", 46, -35.25, 300],
  ] as const) {
    const corrected = correctPlacementGrid(mapId, {
      version: 2,
      step: 0.25,
      x0,
      z0,
      width: 2,
      depth: 2,
      cells: { 0: [900] },
    });
    expect(corrected.cells[0]).toEqual([floor, 900]);
  }
});

it("allows actual grass-blended paving in B Main plaza and mid through the command boundary", () => {
  for (const [x, z, height] of [
    [-20, -30, 1],
    [-10, -30, 1],
    [12.227029, -45.866, 2],
    [11.222262, -59.51704, 2],
  ]) {
    expect(agentGround(x, z)).toBeCloseTo(height, 1);
    const board = createDemo();
    const agent = board.objects[0] as Agent;
    const placed = applyCommands({ ...board, objects: [] }, [
      {
        type: "add",
        object: { ...agent, ...toMap(x, z), surfaceY: null },
      },
    ]);
    expect((placed.objects[0] as Agent).surfaceY).toBeCloseTo(height, 1);
  }
});
it("places agents on the actual ramp instead of the old fixed ground height", () => {
  expect(agentGround(57, -64, 4)).toBeCloseTo(4.92, 2);
  expect(agentGround(57, -65, 4)).toBeGreaterThan(agentGround(57, -64, 4)!);
  const board = createDemo(),
    agent = board.objects[0] as Agent,
    p = toMap(57, -64);
  const moved = applyCommands(board, [
    { type: "patch", id: agent.id, fields: { ...p, surfaceY: null } },
  ]);
  expect((moved.objects[0] as Agent).surfaceY).toBeCloseTo(4.92, 2);
  expect((board.objects[0] as Agent).surfaceY).toBe(4);
});
it("rejects new characters and moves at walls, unsupported positions and below the floor atomically", () => {
  const board = createDemo(),
    old = JSON.stringify(board),
    agent = board.objects[0] as Agent,
    wall = toMap(48, -64);
  expect(agentGround(48, -64)).toBeNull();
  expect(() =>
    applyCommands(board, [
      {
        type: "add",
        object: {
          ...agent,
          id: "wall-agent",
          team: "defense",
          ...wall,
          surfaceY: null,
        },
      },
    ]),
  ).toThrow("無法站立");
  expect(() =>
    applyCommands(board, [
      { type: "patch", id: agent.id, fields: { ...wall, surfaceY: null } },
    ]),
  ).toThrow("保留原本位置");
  expect(() =>
    applyCommands(board, [
      { type: "patch", id: agent.id, fields: { surfaceY: -9 } },
    ]),
  ).toThrow("無法站立");
  expect(JSON.stringify(board)).toBe(old);
});
it("provides valid standing positions for the example without moving old saved plans automatically", () => {
  for (const o of createDemo().objects)
    if (o.kind === "agent") {
      // Source map contract is checked through the same command boundary used by rooms.
      const empty = { ...createDemo(), objects: [] };
      expect(() =>
        applyCommands(empty, [{ type: "add", object: o }]),
      ).not.toThrow();
    }
});

it("uses the same standing height for a new placement and a drag onto a crate or stair", () => {
  const board = createDemo();
  const agent = board.objects[0] as Agent;
  for (const [x, z, expected] of [
    [62, -72.75, 7], // two-metre A Site crate
    [64.5, -70.5, 6.6],
    [57, -65, 5.26], // A Site stair/ramp
  ]) {
    const fields = { ...toMap(x, z), surfaceY: null };
    const added = applyCommands({ ...board, objects: [] }, [
      { type: "add", object: { ...agent, ...fields } },
    ]);
    const moved = applyCommands(board, [
      { type: "patch", id: agent.id, fields },
    ]);
    const movedByCoordinates = applyCommands(board, [
      { type: "patch", id: agent.id, fields: toMap(x, z) },
    ]);
    expect((added.objects[0] as Agent).surfaceY).toBeCloseTo(expected, 2);
    expect(moved.objects[0]).toEqual(added.objects[0]);
    expect(movedByCoordinates.objects[0]).toEqual(added.objects[0]);
  }
});

it("keeps the lower walkway and upper A Rafters as distinct elevations", () => {
  const floors = agentFloors(61.3, -82.1);
  expect(floors).toHaveLength(2);
  expect(floors[0]).toBeCloseTo(5, 1);
  expect(floors[1]).toBeCloseTo(8.06, 1);
  expect(agentGround(61.3, -82.1)).toBeCloseTo(8.06, 1);
  expect(agentGround(61.3, -82.1, 5)).toBeCloseTo(5, 1);
});

it("removes the unsupported Ascent sample and accepts the confirmed replacement cells", () => {
  expect(agentFloors(-25, -60.5)).toEqual([]);
  const board = createDemo();
  const agent = board.objects[0] as Agent;
  const placed = applyCommands({ ...board, objects: [] }, [
    { type: "add", object: { ...agent, ...toMap(70, -69.25), surfaceY: null } },
  ]);
  expect((placed.objects[0] as Agent).surfaceY).toBeCloseTo(5.12);
});

it("drops the unsupported Sunset height without mutating the input or losing a lower floor", () => {
  const grid = {
    version: 2,
    step: 0.25,
    x0: 9.75,
    z0: -50.25,
    width: 3,
    depth: 3,
    cells: { "4": [200, 400] },
  };
  expect(correctPlacementGrid("sunset", grid).cells["4"]).toEqual([200]);
  expect(grid.cells["4"]).toEqual([200, 400]);
});

it("uses the measured Pearl ground height if a projection was the cell's only old surface", () => {
  const grid = {
    version: 2,
    step: 0.25,
    x0: 86,
    z0: 45.75,
    width: 2,
    depth: 2,
    cells: { "0": [1248] },
  };
  expect(correctPlacementGrid("pearl", grid).cells["0"]).toEqual([1109]);
  expect(grid.cells["0"]).toEqual([1248]);
});

it("finds standing ground around every Ascent callout at the area's intended elevation", () => {
  for (const callout of callouts) {
    const areaHeights = [];
    for (let dx = -2; dx <= 2; dx += 0.25)
      for (let dz = -2; dz <= 2; dz += 0.25) {
        const height = agentGround(callout.x / 100 + dx, callout.y / 100 + dz);
        if (height !== null) areaHeights.push(height);
      }
    expect(
      areaHeights.some((height) => Math.abs(height - callout.z / 100) < 1.5),
      callout.en,
    ).toBe(true);
  }
});

it("keeps a lower landing when interpolation overlaps the roof above it", () => {
  const mapId = "lower-landing-fixture";
  registerPlacement(mapId, {
    version: 2,
    step: 0.25,
    x0: 0,
    z0: 0,
    width: 2,
    depth: 2,
    cells: { 0: [1109], 1: [1109], 2: [1109], 3: [1090, 1115] },
    roofCells: { 3: [1115] },
  });
  expect(agentFloors(0.13, 0.13, mapId)).toEqual([10.9]);
  expect(agentGround(0.13, 0.13, 11.15, null, mapId)).toBeNull();
  expect(agentFloors(0, 0, mapId)).toEqual([11.09]);
});

import { isDecorativeSurface } from "../src/viewer/surface-materials";
import { mapPovTerrain } from "../src/viewer/pov-movement";

it("keeps the lower level below Summit steam and ignores its visual surface", () => {
  const grid = correctPlacementGrid("summit", {
    version: 2, step: 0.25, x0: 52.25, z0: 44.75, width: 2, depth: 2,
    cells: { 0: [200, 765, 1024] },
  });
  expect(grid.cells[0]).toEqual([200, 1024]);
  expect(isDecorativeSurface("M_Plummet_Water_Steam_v2.005")).toBe(true);
  expect(isDecorativeSurface("M_Flat_RadialGlow.010")).toBe(true);
  expect(isDecorativeSurface("Tree_3_M1_Conifer_MI.038")).toBe(true);
  expect(isDecorativeSurface("Metal_M5_KingdomMetalTrimConstruction_MI")).toBe(false);
});

it("does not recover a discarded Ascent tree from the adjacent footprint", () => {
  const terrain = mapPovTerrain("ascent");
  for (const x of [-10.75, -10.5, -8.75]) {
    expect(terrain.floors(x, -95.5)).toEqual([1]);
    expect(terrain.contactFloors?.(x, -95.5)).toEqual([1]);
  }
});
