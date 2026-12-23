import { describe, it, expect, vi, afterEach } from "vitest";
import {
  binding,
  defaults,
  normalize,
  readOptions,
  useOptions,
  validKey,
} from "../src/Settings";

afterEach(() => {
  vi.unstubAllGlobals();
  useOptions.setState(defaults, true);
});
describe("local controls", () => {
  it("retains both sides of Shift and Control", () => {
    expect(binding("ShiftRight")).toBe("walk");
    expect(binding("ControlRight")).toBe("crouch");
    expect(normalize("ArrowRight")).toBe("ArrowRight");
  });
  it("rejects reserved shortcuts and invalid settings", () => {
    for (const code of [
      "Escape",
      "Backspace",
      "Delete",
      "Tab",
      "MetaLeft",
      "AltRight",
    ])
      expect(validKey(code)).toBe(false);
    for (const o of [
      { ...defaults, sensitivity: 0 },
      { ...defaults, sensitivity: 4 },
      { ...defaults, keys: { ...defaults.keys, forward: "KeyA" } },
      null,
    ]) {
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(o) });
      expect(readOptions()).toEqual(defaults);
    }
  });
  it("remaps all seven actions without modifying 2D shortcuts", () => {
    const keys = {
      forward: "ArrowUp",
      left: "ArrowLeft",
      right: "ArrowRight",
      back: "ArrowDown",
      walk: "KeyF",
      crouch: "KeyC",
      jump: "KeyJ",
    };
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify({ ...defaults, keys, sensitivity: 1.5 }),
    });
    useOptions.setState(readOptions(), true);
    for (const [a, k] of Object.entries(keys)) expect(binding(k)).toBe(a);
    expect(binding("KeyW")).toBeUndefined();
    expect(useOptions.getState().sensitivity).toBe(1.5);
  });
});
