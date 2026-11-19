import { it, expect } from "vitest";
import * as THREE from "three";
import { smokeSurface } from "../src/viewer/surfaces";
import {
  toMap,
  toWorld,
  makeAbility,
  applyCommands,
  createDemo,
  inverseCommands,
  type Agent,
} from "../src/domain";
import { viewPoint, boardPoint, viewHeading } from "../src/board-coordinates";
import { tacticalAbilities, utilityCategory } from "../src/abilities";
import { smokeVolume } from "../src/viewer/tactical-assets";
function sceneWithBox() {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial(),
  );
  floor.position.y = 4;
  root.add(floor);
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(3, 3, 3),
    new THREE.MeshBasicMaterial(),
  );
  box.position.y = 5.5;
  root.add(box);
  root.updateMatrixWorld(true);
  return root;
}
it("anchors smoke on the box top and on the floor outside the box, ignoring narrow ornaments", () => {
  const root = sceneWithBox(),
    p = toMap(0, 0),
    outside = toMap(6, 0);
  expect(smokeSurface(root, p.u, p.v)).toBeCloseTo(7);
  expect(smokeSurface(root, outside.u, outside.v)).toBeCloseTo(4);
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 1, 0.12),
    new THREE.MeshBasicMaterial(),
  );
  trim.position.y = 7.5;
  root.add(trim);
  root.updateMatrixWorld(true);
  expect(smokeSurface(root, p.u, p.v)).toBeCloseTo(7);
  expect(smokeSurface(new THREE.Group(), p.u, p.v)).toBeNull();
});
it("does not lift smoke onto decorative roof cards or add an arbitrary center offset", () => {
  const root = sceneWithBox(),
    p = toMap(0, 0),
    mat = new THREE.MeshBasicMaterial();
  mat.name = "Terracotta_RoofTile_MI";
  const roof = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
    mat,
  );
  roof.position.y = 9;
  root.add(roof);
  root.updateMatrixWorld(true);
  expect(smokeSurface(root, p.u, p.v)).toBeCloseTo(7);
  expect(smokeVolume("Omen", 4.1, new THREE.Texture()).position.y).toBe(0);
});
it("places attacker spawn below defender spawn and preserves canonical coordinates and POV heading", () => {
  const attack = viewPoint(0.817395, 0.569042),
    defense = viewPoint(0.13175039, 0.433575522);
  expect(attack.y).toBeGreaterThan(defense.y);
  for (const [u, v] of [
    [0.2, 0.3],
    [0.8, 0.6],
    [0, 1],
  ]) {
    const q = viewPoint(u, v),
      p = boardPoint(q.x, q.y);
    expect(p.u).toBeCloseTo(u);
    expect(p.v).toBeCloseTo(v);
    expect(toWorld(p.u, p.v).x).toBeCloseTo(toWorld(u, v).x, 10);
    expect(toWorld(p.u, p.v).z).toBeCloseTo(toWorld(u, v).z, 10);
  }
});
it("flips the defender view by 180 degrees and maps edits back to the same board coordinates", () => {
  const normal = viewPoint(0.3, 0.8);
  const flipped = viewPoint(0.3, 0.8, true);
  expect(flipped.x + normal.x).toBeCloseTo(1);
  expect(flipped.y + normal.y).toBeCloseTo(1);
  const position = boardPoint(flipped.x, flipped.y, true);
  expect(position.u).toBeCloseTo(0.3);
  expect(position.v).toBeCloseTo(0.8);
  expect(viewHeading(30, true) - viewHeading(30)).toBe(180);
});
it("caps each team on add and transfer and can undo a clear of a legacy board", () => {
  const demo = createDemo();
  const agent = demo.objects.find(
    (object): object is Agent => object.kind === "agent",
  )!;
  const members = Array.from({ length: 5 }, (_, i) => ({
    ...agent,
    id: `attack-${i}`,
    team: "attack" as const,
  }));
  const defender = { ...agent, id: "defender", team: "defense" as const };
  const board = { ...demo, objects: [...members, defender] };
  expect(() =>
    applyCommands(board, [
      { type: "add", object: { ...members[0], id: "sixth" } },
    ]),
  ).toThrow("最多只能放置 5 位");
  expect(() =>
    applyCommands(board, [
      { type: "patch", id: defender.id, fields: { team: "attack" } },
    ]),
  ).toThrow("最多只能放置 5 位");
  const legacy = {
    ...board,
    objects: [...board.objects, { ...members[0], id: "legacy-sixth" }],
  };
  const commands = [{ type: "clear" as const }];
  const cleared = applyCommands(legacy, commands);
  expect(cleared).toEqual({ ...legacy, objects: [] });
  expect(
    applyCommands(cleared, inverseCommands(legacy, commands), true),
  ).toEqual(legacy);
});
it("allows the same agent on opposing teams and rejects new same-team duplicates", () => {
  const board = createDemo();
  const original = board.objects.find((o): o is Agent => o.kind === "agent")!;
  const duplicate = { ...original, id: "another" };
  expect(() =>
    applyCommands(board, [{ type: "add", object: duplicate }]),
  ).toThrow("不能重複配置");
  const opposing = applyCommands(board, [
    { type: "add", object: { ...duplicate, team: "defense" } },
  ]);
  expect(opposing.objects).toHaveLength(board.objects.length + 1);
  expect(() =>
    applyCommands(opposing, [
      { type: "patch", id: duplicate.id, fields: { team: original.team } },
    ]),
  ).toThrow("不能重複配置");
});
it("offers observed working markers and hides incomplete water-wall placement without losing old plans", () => {
  expect(tacticalAbilities("Jett")).toHaveLength(4);
  expect(tacticalAbilities("Chamber")).toHaveLength(4);
  expect(tacticalAbilities("Omen")).toHaveLength(4);
  expect(utilityCategory("Sage", "Ability2")).toBe("標記");
  expect(utilityCategory("Chamber", "Ability2")).toBe("範圍");
  expect(utilityCategory("Harbor", "Ability1")).toBeUndefined();
  expect(tacticalAbilities("Harbor").some((a) => a.slot === "Ability1")).toBe(
    false,
  );
  expect(makeAbility("Harbor", "Ability1", 0.5, 0.5, "attack").slot).toBe(
    "Ability1",
  );
  expect(utilityCategory("Killjoy", "Ability2")).toBe("陷阱");
  expect(
    makeAbility("Chamber", "Ability2", 0.5, 0.5, "attack", null).slot,
  ).toBe("Ability2");
});
