import { it, expect } from "vitest";
import agents from "../src/agents.json";
import agentModels from "../src/agent-models.json";
import abilityModels from "../src/ability-models.json";
import { abilityDefinition } from "../src/abilities";
import {
  createDemo,
  makeAbility,
  applyCommands,
  abilityStock,
  BoardSchema,
  toMap,
} from "../src/domain";
import { openSync, readSync, closeSync, statSync } from "node:fs";
it("checks cast distance independently from length and keeps legacy positions editable", () => {
  const demo = createDemo();
  const sample = demo.objects.find((o) => o.kind === "agent")!;
  const caster = { ...sample, agentKey: "Brimstone", ...toMap(0, 0) };
  const point = toMap(55, 0);
  const smoke = makeAbility(
    "Brimstone",
    "Ability2",
    point.u,
    point.v,
    caster.team,
    caster.id,
  );
  const board = { ...demo, objects: [caster] };
  const placed = applyCommands(board, [{ type: "add", object: smoke }]);
  expect(() =>
    applyCommands(placed, [
      { type: "patch", id: smoke.id, fields: toMap(55.1, 0) },
    ]),
  ).toThrow("超出施放距離");
  const far = { ...smoke, ...toMap(65, 0) };
  expect(() => applyCommands(board, [{ type: "add", object: far }])).toThrow(
    "超出施放距離",
  );
  expect(
    applyCommands({ ...board, objects: [] }, [{ type: "add", object: far }])
      .objects,
  ).toHaveLength(1);
  expect(
    applyCommands({ ...board, objects: [caster, far] }, [
      { type: "patch", id: smoke.id, fields: toMap(60, 0) },
    ]).objects,
  ).toHaveLength(2);
  const wall = makeAbility("Phoenix", "Grenade", 0.5, 0.5, "attack");
  expect(wall.length).toBe(21);
  const walled = applyCommands(board, [{ type: "add", object: wall }]);
  expect(() =>
    applyCommands(walled, [
      { type: "patch", id: wall.id, fields: { length: 22 } },
    ]),
  ).toThrow("技能長度");
  expect(() =>
    applyCommands(walled, [
      { type: "patch", id: wall.id, fields: { length: 0.5 } },
    ]),
  ).toThrow("技能長度");
});
it("limits placement per agent and team regardless of the selected owner", () => {
  const board = createDemo();
  const place = (
    agent: string,
    slot: Parameters<typeof makeAbility>[1],
    ownerId: string | null = null,
  ) => makeAbility(agent, slot, 0.5, 0.5, "attack", ownerId);
  const drone = place("Sova", "Grenade");
  const smoke = place("Jett", "Grenade");
  const current = applyCommands(
    board,
    [drone, smoke, place("Jett", "Grenade", "another-marker")].map(
      (object) => ({ type: "add" as const, object }),
    ),
  );
  expect(
    abilityStock(current.objects, "Jett", "Grenade", "attack"),
  ).toMatchObject({ max: 2, remaining: 0 });
  expect(() =>
    applyCommands(current, [
      { type: "add", object: place("Sova", "Grenade", "another-marker") },
    ]),
  ).toThrow("技能數量已達上限");
  expect(() =>
    applyCommands(current, [{ type: "add", object: place("Jett", "Grenade") }]),
  ).toThrow("技能數量已達上限");
  const defense = { ...place("Sova", "Grenade"), team: "defense" as const };
  const both = applyCommands(current, [{ type: "add", object: defense }]);
  expect(() =>
    applyCommands(both, [
      { type: "patch", id: defense.id, fields: { team: "attack" } },
    ]),
  ).toThrow("技能數量已達上限");
  const removed = applyCommands(both, [{ type: "remove", id: drone.id }]);
  expect(
    abilityStock(removed.objects, "Sova", "Grenade", "attack").remaining,
  ).toBe(1);
});

it("shares stock across skill modes and leaves legacy overages editable", () => {
  const board = createDemo();
  const add = (agent: string, slot: Parameters<typeof makeAbility>[1]) => ({
    type: "add" as const,
    object: makeAbility(agent, slot, 0.5, 0.5, "attack"),
  });
  const current = applyCommands(board, [
    ...Array.from({ length: 4 }, () => add("Astra", "Star")),
    add("Astra", "Ability2"),
    add("Miks", "Grenade"),
    add("Miks", "Heal"),
    add("Reyna", "Ability1"),
    add("Reyna", "Ability2"),
  ]);
  for (const [agent, slot] of [
    ["Astra", "Ability1"],
    ["Miks", "Heal"],
    ["Reyna", "Ability2"],
  ] as const)
    expect(() => applyCommands(current, [add(agent, slot)])).toThrow(
      "技能數量已達上限",
    );
  const legacyDrone = add("Sova", "Grenade").object;
  const legacy = BoardSchema.parse({
    ...current,
    objects: [...current.objects, legacyDrone, add("Sova", "Grenade").object],
  });
  expect(
    applyCommands(legacy, [
      { type: "patch", id: legacyDrone.id, fields: { u: 0.6 } },
    ]).objects.find((o) => o.id === legacyDrone.id)?.u,
  ).toBe(0.6);
});
it("provides local icons and distinct slots including observed variants", () => {
  for (const a of agents) {
    expect(a.abilities).toHaveLength(["Astra", "Miks"].includes(a.key) ? 5 : 4);
    expect(new Set(a.abilities.map((b) => b.slot)).size).toBe(
      a.abilities.length,
    );
    for (const b of a.abilities) {
      const d = abilityDefinition(a.key, b.slot)!;
      expect(d.name).toBeTruthy();
      expect(d.icon).toContain("/abilities/");
      expect(d.key).toMatch(/^[CQEXFV]$/);
      expect(statSync("public" + d.icon).size).toBeGreaterThan(100);
    }
  }
});
it("keeps agent identity, owner and independent dimensions across save and commands", () => {
  const b = createDemo(),
    a = makeAbility(
      "Brimstone",
      "Ability2",
      0.5,
      0.5,
      "attack",
      b.objects[0].id,
    ),
    v = makeAbility("Viper", "Ability2", 0.6, 0.5, "defense");
  const next = applyCommands(b, [
    { type: "add", object: a },
    { type: "add", object: v },
    { type: "patch", id: v.id, fields: { heading: 90, length: 25 } },
  ]);
  const restored = BoardSchema.parse(JSON.parse(JSON.stringify(next)));
  expect(restored.objects.find((o) => o.id === a.id)).toEqual(a);
  expect(abilityDefinition("Brimstone", "Ability2")!.shape).toBe("smoke");
  expect(abilityDefinition("Viper", "Ability2")!.shape).toBe("wall");
  expect((restored.objects.find((o) => o.id === v.id) as any).length).toBe(25);
  expect(() =>
    makeAbility("Unknown", "Ability2", 0.5, 0.5, "attack"),
  ).toThrow();
});
it("rejects nonexistent agent abilities and invalid dimensions without changing board", () => {
  const b = createDemo(),
    a = makeAbility("Omen", "Ability2", 0.5, 0.5, "attack");
  expect(() =>
    applyCommands(b, [{ type: "add", object: { ...a, agentKey: "Unknown" } }]),
  ).toThrow();
  expect(() =>
    applyCommands(b, [{ type: "add", object: { ...a, radius: Infinity } }]),
  ).toThrow();
  expect(b.objects).toHaveLength(6);
  expect(() =>
    applyCommands(b, [
      { type: "patch", id: b.objects[0].id, fields: { agentKey: "Unknown" } },
    ]),
  ).toThrow();
});
it("ships valid textured agent GLBs and explicitly identifies reconstructed device materials", () => {
  expect(Object.keys(agentModels)).toHaveLength(30);
  expect(Object.keys(abilityModels).length).toBeGreaterThanOrEqual(24);
  for (const entry of [
    ...Object.values(agentModels),
    ...Object.values(abilityModels),
  ]) {
    const path = "public" + entry.url,
      fd = openSync(path, "r"),
      header = Buffer.alloc(20);
    readSync(fd, header, 0, 20, 0);
    expect(header.toString("ascii", 0, 4)).toBe("glTF");
    expect(header.readUInt32LE(4)).toBe(2);
    expect(header.readUInt32LE(8)).toBe(statSync(path).size);
    const json = Buffer.alloc(header.readUInt32LE(12));
    readSync(fd, json, 0, json.length, 20);
    const data = JSON.parse(json.toString());
    expect(data.meshes.length).toBeGreaterThan(0);
    if (data.images?.length)
      expect(entry.materialStatus).toBe("native-textures");
    else expect(entry.materialStatus).toBe("reconstructed");
    closeSync(fd);
  }
  expect(
    Object.values(agentModels).every(
      (e) => e.materialStatus === "native-textures",
    ),
  ).toBe(true);
  expect(
    Object.values(abilityModels).filter(
      (e) => e.materialStatus === "reconstructed",
    ),
  ).toHaveLength(2);
});
