import { it, expect } from "vitest";
import { agentGround } from "../src/placement";
import { applyCommands, createDemo, toMap, type Agent } from "../src/domain";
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
