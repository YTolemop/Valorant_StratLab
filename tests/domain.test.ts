import { describe, it, expect } from "vitest";
import {
  toMap,
  toWorld,
  headingToYaw,
  yawToHeading,
  applyCommands,
  inverseCommands,
  createDemo,
  BoardSchema,
} from "../src/domain";
describe("coordinate contract", () => {
  it("round trips map positions including rotated axes", () => {
    for (const [x, z] of [
      [58.5, -58],
      [-40, 12],
      [0, 0],
    ]) {
      const p = toMap(x, z),
        w = toWorld(p.u, p.v);
      expect(w.x).toBeCloseTo(x, 8);
      expect(w.z).toBeCloseTo(z, 8);
    }
    const a = toMap(10, 0),
      b = toMap(0, 10);
    expect(a.v).toBeLessThan(toMap(0, 0).v);
    expect(b.u).toBeGreaterThan(toMap(0, 0).u);
  });
  it("matches camera forward vector for all map cardinal headings", () => {
    for (const h of [0, 90, 180, 270]) {
      const yaw = headingToYaw(h),
        p = toMap(-Math.sin(yaw), -Math.cos(yaw)),
        origin = toMap(0, 0);
      expect((p.u - origin.u) / 0.007).toBeCloseTo(
        Math.sin((h * Math.PI) / 180),
      );
      expect((p.v - origin.v) / 0.007).toBeCloseTo(
        -Math.cos((h * Math.PI) / 180),
      );
      expect(yawToHeading(yaw)).toBeCloseTo(h);
    }
  });
});
describe("shared commands and persistence boundary", () => {
  it("keeps unrelated concurrent fields and supports inverse operations", () => {
    const b = createDemo(),
      id = b.objects[0].id;
    const c = [{ type: "patch" as const, id, fields: { label: "先手" } }];
    const after = applyCommands(b, c);
    const merged = applyCommands(after, [
      { type: "patch", id, fields: { heading: 90 } },
    ]);
    expect(merged.objects[0].label).toBe("先手");
    expect((merged.objects[0] as any).heading).toBe(90);
    expect(applyCommands(after, inverseCommands(b, c))).toEqual(b);
  });
  it("rejects invalid batches atomically without mutating original", () => {
    const b = createDemo(),
      before = JSON.stringify(b);
    expect(() =>
      applyCommands(b, [
        { type: "rename", name: "新戰術" },
        { type: "patch", id: b.objects[0].id, fields: { u: 2 } },
      ]),
    ).toThrow();
    expect(JSON.stringify(b)).toBe(before);
  });
  it("rejects unknown map revision, duplicate identities and extra fields", () => {
    const b = createDemo();
    expect(
      BoardSchema.safeParse({ ...b, mapRevision: "old-map" }).success,
    ).toBe(false);
    expect(
      BoardSchema.safeParse({ ...b, objects: [b.objects[0], b.objects[0]] })
        .success,
    ).toBe(false);
    expect(BoardSchema.safeParse({ ...b, script: "evil" }).success).toBe(false);
    expect(BoardSchema.parse(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });
});
