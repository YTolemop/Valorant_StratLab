import { expect, it } from "vitest";
import { headingToYaw } from "../src/domain";
import {
  advancePovMotion,
  POV_MOTION,
  povEyeY,
  startPovMotion,
} from "../src/viewer/pov-movement";

const yaw = headingToYaw(0);
const input = { forward: 0, right: 0, walk: false, crouch: false, jump: false };
const open = { floors: () => [0], hitsWall: () => false };
const origin = { x: 0, y: 0, z: 0 };

it("keeps all four movement directions relative to the mouse heading", () => {
  const turned = headingToYaw(90);
  const directions = [
    { forward: 1, right: 0, x: 0, z: 1 },
    { forward: -1, right: 0, x: 0, z: -1 },
    { forward: 0, right: -1, x: 1, z: 0 },
    { forward: 0, right: 1, x: -1, z: 0 },
  ];
  for (const { forward, right, x, z } of directions) {
    const state = startPovMotion(origin);
    for (let i = 0; i < 120; i++)
      advancePovMotion(state, { ...input, forward, right }, turned, open);
    const distance = Math.hypot(state.feet.x, state.feet.z);
    expect(state.feet.x / distance).toBeCloseTo(x);
    expect(state.feet.z / distance).toBeCloseTo(z);
  }
});

it("accelerates to the run cap, preserves it diagonally and brakes on release", () => {
  const state = startPovMotion(origin);
  const speed = () => Math.hypot(state.vx, state.vz);
  for (let i = 0; i < 36; i++) {
    advancePovMotion(state, { ...input, forward: 1, right: 1 }, yaw, open);
    expect(speed()).toBeCloseTo((6.75 * (i + 1)) / 36);
  }
  for (let i = 0; i < 100; i++)
    advancePovMotion(state, { ...input, forward: 1, right: 1 }, yaw, open);
  expect(speed()).toBeCloseTo(6.75);
  expect(state.feet.x).toBeCloseTo(state.feet.z);
  for (let i = 0; i < 21; i++) advancePovMotion(state, input, yaw, open);
  expect(speed()).toBe(0);
});

it("brakes on an opposite input before accelerating the other way", () => {
  const state = startPovMotion(origin);
  state.vx = POV_MOTION.runSpeed;
  for (let i = 0; i < 19; i++) {
    advancePovMotion(state, { ...input, forward: -1 }, yaw, open);
  }
  expect(state.vx).toBeGreaterThan(0);
  advancePovMotion(state, { ...input, forward: -1 }, yaw, open);
  expect(state.vx).toBeLessThan(0);
  for (let i = 0; i < 36; i++) {
    advancePovMotion(state, { ...input, forward: -1 }, yaw, open);
  }
  expect(state.vx).toBeCloseTo(-6.75);
});

it("lowers and restores eye height and applies the crouch and walk speed caps", () => {
  const state = startPovMotion(origin);
  for (let i = 0; i < 50; i++) {
    advancePovMotion(state, { ...input, crouch: true, forward: 1 }, yaw, open);
  }
  expect(povEyeY(state, 1.75)).toBeCloseTo(1.2);
  expect(povEyeY(state, 0.5)).toBeGreaterThan(state.feet.y);
  expect(state.vx).toBeCloseTo(POV_MOTION.crouchSpeed);
  for (let i = 0; i < 50; i++) {
    advancePovMotion(state, { ...input, walk: true, forward: 1 }, yaw, open);
  }
  expect(povEyeY(state, 1.75)).toBeCloseTo(1.75);
  expect(state.vx).toBeCloseTo(POV_MOTION.walkSpeed);
});

it("follows the calibrated jump arc and lands on a reachable higher surface", () => {
  const state = startPovMotion(origin);
  advancePovMotion(state, { ...input, jump: true }, yaw, open);
  let peak = state.feet.y;
  let ticks = 1;
  while (!state.grounded && ticks < 100) {
    advancePovMotion(state, input, yaw, open);
    peak = Math.max(state.feet.y, peak);
    ticks++;
  }
  expect(state.feet.y).toBe(0);
  expect(peak).toBeCloseTo(0.72);
  expect(ticks * POV_MOTION.tick).toBeCloseTo(0.71, 2);

  const ledge = {
    floors: (x: number) => (x < 0.4 ? [0] : [0.55]),
    hitsWall: (x: number, _z: number, y: number) => x >= 0.4 && y < 0.55,
  };
  advancePovMotion(state, { ...input, forward: 1, jump: true }, yaw, ledge);
  for (let i = 0; i < 100; i++)
    advancePovMotion(state, { ...input, forward: 1 }, yaw, ledge);
  expect(state.grounded).toBe(true);
  expect(state.lastStanding.y).toBe(0.55);
  expect(state.lastStanding.x).toBeGreaterThan(0.4);
});

it("keeps the active level under bridges and prevents jump-through-wall movement", () => {
  const terrain = {
    floors: (x: number) => (x < 0.7 ? [0, 4] : [4]),
    hitsWall: (x: number) => x >= 0.7,
  };
  const state = startPovMotion(origin);
  for (let i = 0; i < 80; i++)
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet.x).toBeLessThan(0.7);
  expect(state.feet.y).toBe(0);
  advancePovMotion(state, { ...input, forward: 1, jump: true }, yaw, terrain);
  for (let i = 0; i < 90; i++)
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet.x).toBeLessThan(0.7);
  expect(state.feet.y).toBe(0);
});

it("stops the jump at a low ceiling and keeps a crouched capsule under an overhang", () => {
  const terrain = {
    floors: (x: number, _z: number, crouching = false) =>
      x < 0.3 || crouching ? [0] : [],
    hitsWall: () => false,
    ceiling: (x: number) => (x < 0.3 ? 2.25 : 1.5),
  };
  const state = startPovMotion(origin);
  let peak = 0;
  for (let i = 0; i < 90; i++) {
    advancePovMotion(state, { ...input, jump: i === 0 }, yaw, terrain);
    peak = Math.max(peak, state.feet.y);
  }
  expect(peak).toBeCloseTo(0.25);
  for (let i = 0; i < 75; i++) {
    advancePovMotion(
      state,
      { ...input, crouch: true, forward: 1 },
      yaw,
      terrain,
    );
  }
  expect(state.feet.x).toBeGreaterThan(0.3);
  for (let i = 0; i < 60; i++) advancePovMotion(state, input, yaw, terrain);
  expect(povEyeY(state, 1.75)).toBeLessThan(1.5);
  expect(state.lastStanding.x).toBeLessThan(0.3);
});

it("allows tucking the feet over a ledge during a jump", () => {
  const terrain = {
    floors: (x: number) => (x < 0.4 ? [0] : [0.9]),
    hitsWall: (x: number, _z: number, y: number) => x >= 0.4 && y < 0.9,
  };
  const state = startPovMotion(origin);
  for (let i = 0; i < 120; i++) {
    advancePovMotion(
      state,
      { ...input, jump: i === 0, forward: 1, crouch: i > 4 },
      yaw,
      terrain,
    );
  }
  expect(state.feet.x).toBeGreaterThan(0.4);
  expect(state.feet.y).toBe(0.9);
});

it("accepts jump while Ctrl is already held without adding a second takeoff lift", () => {
  const state = startPovMotion(origin);
  for (let i = 0; i < 25; i++)
    advancePovMotion(state, { ...input, crouch: true }, yaw, open);

  let peak = 0;
  for (let i = 0; i < 120; i++) {
    advancePovMotion(
      state,
      { ...input, crouch: true, jump: i === 0 },
      yaw,
      open,
    );
    peak = Math.max(peak, state.feet.y);
  }
  expect(peak).toBeCloseTo(0.72);
  expect(state.feet.y).toBe(0);
});
