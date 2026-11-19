import { expect, it } from "vitest";
import agents from "../src/agents.json";
import { abilityDefinition, tacticalAbilities } from "../src/abilities";
import {
  coneAngle,
  directionDistance,
  directionHeading,
  resizedLength,
} from "../src/ability-geometry";
import {
  BoardSchema,
  createDemo,
  makeAbility,
  applyCommands,
  inverseCommands,
} from "../src/domain";
it("covers every known skill and keeps only unverified High Tide out of the palette", () => {
  expect(agents).toHaveLength(30);
  expect(agents.reduce((n, a) => n + a.abilities.length, 0)).toBe(122);
  expect(agents.reduce((n, a) => n + tacticalAbilities(a.key).length, 0)).toBe(
    121,
  );
  for (const a of agents)
    for (const b of a.abilities) {
      const d = abilityDefinition(a.key, b.slot)!;
      expect(d.style).toBeTruthy();
      expect(d.available).toBe(!(a.key === "Harbor" && b.slot === "Ability1"));
    }
  expect(abilityDefinition("Deadlock", "Grenade")?.style).toBe("cross");
  expect(abilityDefinition("Deadlock", "Ability2")?.texture).toBe("mesh");
  expect(abilityDefinition("Neon", "Grenade")?.style).toBe("double-line");
});
it("rotates directions independently from range and uses forward vs centered length correctly", () => {
  const forward = abilityDefinition("Breach", "Ultimate")!,
    centered = abilityDefinition("Sage", "Grenade")!;
  expect(directionHeading(270, 100, 0)).toBe(0);
  expect(directionHeading(90, 0, 0)).toBe(90);
  expect(directionDistance(forward, 20)).toBe(140);
  expect(directionDistance(centered, 20)).toBe(70);
  expect(resizedLength(forward, 0, -140)).toBe(20);
  expect(resizedLength(centered, 0, -35)).toBe(10);
  expect(resizedLength(centered, 0, -70)).toBe(10.4);
  expect(coneAngle(20, 20)).toBeCloseTo(53.13, 2);
  expect(coneAngle(20, 10)).toBeLessThan(coneAngle(20, 20));
});
it("round trips Hush and extra variants through saves, undo and shared commands", () => {
  const board = createDemo(),
    skills = [
      makeAbility("Hush", "Ability2", 0.5, 0.5, "attack"),
      makeAbility("Astra", "Star", 0.6, 0.5, "attack"),
      makeAbility("Miks", "Heal", 0.5, 0.6, "defense"),
    ];
  const commands = skills.map((object) => ({ type: "add" as const, object }));
  const next = applyCommands(board, commands);
  expect(BoardSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
  expect(applyCommands(next, inverseCommands(board, commands))).toEqual(board);
});
