import { footprintAt } from "../src/viewer/footprint";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { headingToYaw } from "../src/domain";
import { agentGround, registerPlacement } from "../src/placement";
import { registerVision } from "../src/vision";
import {
  advancePovMotion,
  mapPovTerrain,
  POV_MOTION,
  povEyeY,
  startPovMotion,
} from "../src/viewer/pov-movement";

const yaw = headingToYaw(0);
const input = { forward: 0, right: 0, walk: false, crouch: false, jump: false };
const open = { floors: () => [0], hitsWall: () => false };
const origin = { x: 0, y: 0, z: 0 };

it("supports obstacle tops while rejecting the roof for placement and crouched landing", () => {
  const mapId = "standing-surface-test";
  registerPlacement(mapId, {
    version: 2,
    x0: 0,
    z0: 0,
    step: 0.25,
    width: 3,
    depth: 3,
    cells: { 0: [0, 250, 500], 1: [0, 500] },
    roofCells: { 0: [500] },
  });
  const terrain = mapPovTerrain(mapId, {
    version: 1,
    revision: "test",
    ceilings: {},
    crouch: { 0: [500] },
  });
  expect(agentGround(0, 0, null, null, mapId)).toBe(2.5);
  expect(agentGround(0, 0, 5, null, mapId)).toBeNull();
  expect(terrain.floors(0, 0, true)).toEqual([0, 2.5]);
  expect(terrain.floors(0.125, 0)).not.toContain(5);
  const state = startPovMotion({ ...origin, y: 5.2 });
  state.grounded = false;
  for (let tick = 0; tick < 120; tick++) {
    advancePovMotion(state, { ...input, crouch: true }, yaw, terrain);
  }
  expect(state.grounded).toBe(true);
  expect(state.feet.y).toBe(2.5);
});

it("walks down the Ascent steps, across the brick paving and through the doorway", () => {
  const terrain = mapPovTerrain("ascent");
  for (const x of [59.75, 60, 61, 62]) {
    const state = startPovMotion({ x, y: 5, z: -67 });
    for (const heading of [90, 270]) {
      for (let tick = 0; tick < 255; tick++) {
        advancePovMotion(state, { ...input, forward: 1 }, headingToYaw(heading), terrain);
        expect(state.feet.y).toBeGreaterThanOrEqual(3.95);
        const onPaving = state.feet.z >= -62 && state.feet.z <= -57;
        if (onPaving) {
          expect(state.grounded).toBe(true);
          expect(state.feet.y).toBeLessThan(4.1);
        }
      }
      if (heading === 90) expect(state.feet.z).toBeGreaterThan(-54);
      else expect(state.feet.z).toBeLessThan(-63);
    }
  }
});

it("keeps the Fracture B Tree ramp walkable in both directions", () => {
  const mapId = "fracture";
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`../public/maps/${mapId}/${name}.json`, import.meta.url), "utf8"));
  registerPlacement(mapId, read("placement"));
  registerVision(mapId, read("vision"));
  const terrain = mapPovTerrain(mapId, read("pov-clearance"));

  expect(terrain.floors(48.75, -37.5)).toEqual([3.41]);
  expect(agentGround(48.75, -37.5, 2.91, null, mapId)).toBe(3.41);

  for (const z of [-37.75, -37.5, -37.25]) {
    for (const [x, heading, target] of [[47.75, 0, 50.25], [50.25, 180, 47.75]]) {
      const state = startPovMotion({ x, y: Math.max(...terrain.floors(x, z)), z });
      for (let tick = 0; tick < 63; tick++) {
        advancePovMotion(state, { ...input, forward: 1 }, headingToYaw(heading), terrain);
        expect(state.grounded).toBe(true);
        expect(state.feet.y).toBeGreaterThan(3.09);
      }
      expect(Math.abs(state.feet.x - target)).toBeLessThan(0.1);
    }
  }

  for (const x of [48.75, 50.25]) {
    for (const [z, heading, target] of [[-48.5, 90, -35.5], [-35.5, 270, -48.5]]) {
      const state = startPovMotion({ x, y: Math.max(...terrain.floors(x, z)), z });
      for (let tick = 0; tick < 255; tick++) {
        advancePovMotion(state, { ...input, forward: 1 }, headingToYaw(heading), terrain);
        expect(state.grounded).toBe(true);
        expect(state.feet.y).toBeGreaterThan(2.95);
      }
      expect(Math.abs(state.feet.z - target)).toBeLessThan(0.4);
    }
  }

  // The mesh closes the east side of the ramp at x ≈ 52.09.
  const wallApproach = startPovMotion({ x: 50.25, y: Math.max(...terrain.floors(50.25, -37.5)), z: -37.5 });
  for (let tick = 0; tick < 120; tick++) {
    advancePovMotion(wallApproach, { ...input, forward: 1 }, yaw, terrain);
  }
  expect(wallApproach.feet.x).toBeGreaterThan(51.3);
  expect(wallApproach.feet.x).toBeLessThan(52.09);
  expect(wallApproach.grounded).toBe(true);
});

it("descends a supported step even where the airborne wall sample overlaps its lip", () => {
  const terrain = {
    floors: (x: number) => x < 1 ? [11.28] : [11],
    hitsWall: (x: number) => Math.abs(x - 1) < 0.1,
  };
  const state = startPovMotion({ ...origin, y: 11.28 });
  for (let i = 0; i < 100; i++)
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet.x).toBeGreaterThan(3);
  expect(state.feet.y).toBe(11);
});

it("runs across a narrow floor seam while keeping both feet at road height", () => {
  const terrain = { ...open, floors: (x: number) => x < 1 || x > 1.2 ? [0] : [] };
  const state = startPovMotion(origin);
  for (let i = 0; i < 100; i++) {
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
    expect(state.grounded).toBe(true);
    expect(state.feet.y).toBe(0);
  }
  expect(state.feet.x).toBeGreaterThan(3);
});

it("leaves an unsupported edge, falls past the lip and lands on a deep lower floor", () => {
  const terrain = {
    floors: (x: number) => x < 1 ? [0] : x < 2 ? [] : [-18],
    hitsWall: () => false,
    contains: (x: number) => x < 10,
  };
  const state = startPovMotion(origin);
  let crossedLip = false;
  for (let i = 0; i < 350; i++) {
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
    if (state.feet.x > 1 && state.feet.x < 2 && state.feet.y < 0)
      crossedLip = true;
  }
  expect(crossedLip).toBe(true);
  expect(state.grounded).toBe(true);
  expect(state.feet.y).toBe(-18);
  expect(state.feet.x).toBeGreaterThan(9.9);
  expect(state.feet.x).toBeLessThan(10);
});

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

it.each(["wall", "solid", "ceiling", "missing tread"])("rejects a stair with a %s", obstacle => {
  const state = startPovMotion(origin);
  const terrain = {
    closedMap: true,
    floors: (x: number) => [x > 0.12 && obstacle !== "missing tread" ? 0.25 : 0],
    contactFloors: () => [0, 0.25],
    hitsWall: (_x: number, _z: number, y: number) => y < 0.2 || obstacle === "wall",
    hitsSolid: () => obstacle === "solid",
    ceiling: () => obstacle === "ceiling" ? 2.1 : Infinity,
  };
  for (let i = 0; i < 60; i++)
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet).toEqual(origin);
});

it("prevents a void fall even while braking or jumping outward", () => {
  const terrain = { ...open, requireLanding: true, floors: (x: number) => x < 1 ? [0] : [] };
  for (const jump of [false, true]) {
    const state = startPovMotion(origin);
    for (let frame = 0; frame < 280; frame++) {
      advancePovMotion(state, { ...input, forward: Number(frame < 180), jump: jump && frame === 20 }, yaw, terrain);
      expect(state.feet.x).toBeLessThan(1);
      expect(state.feet.y).toBeGreaterThanOrEqual(0);
    }
    expect(state.grounded).toBe(true);
    expect(state.feet.x).toBeGreaterThan(0.90);
  }
});

it("keeps a lower landing open and stops only at the unsupported far side", () => {
  const terrain = {
    ...open, requireLanding: true,
    floors: (x: number) => x < 1 ? [0] : x < 6 ? [-3] : [],
  };
  const state = startPovMotion(origin);
  let fell = false;
  for (let i = 0; i < 240; i++) {
    advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
    fell ||= !state.grounded;
    expect(state.feet.y).toBeGreaterThanOrEqual(-3);
  }
  expect(fell).toBe(true);
  expect(state.feet.y).toBe(-3);
  expect(state.feet.x).toBeGreaterThan(5.9);
  expect(state.feet.x).toBeLessThan(6);
});

it("keeps a two-sided seam walkable and supports a vertical jump from it", () => {
  const terrain = { ...open, requireLanding: true, floors: (x: number) => Math.abs(x) < 0.1 ? [] : [0] };
  const state = startPovMotion(origin);
  for (let i = 0; i < 150; i++)
    advancePovMotion(state, { ...input, jump: i === 0 }, yaw, terrain);
  expect(state.grounded).toBe(true);
  expect(state.feet.y).toBe(0);
  for (let i = 0; i < 35; i++) advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet.x).toBeGreaterThan(0.3);
});

it("does not use a platform above the step limit as a safety floor", () => {
  const terrain = { ...open, requireLanding: true, floors: (x: number) => [x < 1 ? 0 : 0.45] };
  const state = startPovMotion(origin);
  for (let i = 0; i < 180; i++) advancePovMotion(state, { ...input, forward: 1 }, yaw, terrain);
  expect(state.feet.x).toBeLessThan(1);
  expect(state.feet.y).toBe(0);
  expect(state.grounded).toBe(true);
});

it("moves up to a wall without discarding a full tick or crossing it", () => {
  const state=startPovMotion(origin);
  const terrain={...open,hitsSolid:(x:number)=>x>=.583};
  for(let i=0;i<60;i++)
    advancePovMotion(state,{...input,forward:1,walk:true},yaw,terrain);
  expect(state.feet.x).toBeGreaterThan(.58);
  expect(state.feet.x).toBeLessThan(.583);
});

it.each([
  ["lotus",84,3.33,39.25],
  ["fracture",130,2.54,-7.75],
  ["summit",10.5,2.03,59],
  ["bind",3.5,-1.72,2],
  ["bind",108.25,2.03,8.5],
  ["bind",94.25,2,5],
  ["icebox",3.25,1,32.25],
  ["breeze",70,6.02,-1.75],
  ["pearl",46.5,7,33.25],
  ["icebox",-33.75,4.52,30],
  ["fracture",59.75,4.25,-53.5],
] as const)("keeps the surveyed %s floor free without clearing higher walls", (id,x,y,z)=>{
  const load=(file:string)=>JSON.parse(readFileSync("public/maps/"+id+"/"+file+".json","utf8"));
  registerPlacement(id,load("placement"));
  registerVision(id,load("vision"));
  const terrain=mapPovTerrain(id,load("pov-clearance"));
  expect(terrain.floors(x,z)).toContain(y);
  if (id === "bind" && x > 108) expect(terrain.floors(x,z).every(h=>h<10)).toBe(true);
  if (id === "summit") expect(terrain.floors(x,z)).not.toContain(2.16);
  expect(terrain.hitsWall(x,z,y,2)).toBe(false);
  expect(terrain.hitsSolid?.(x,z,y,2)).toBe(false);
});

it.each([
  ["bind", 3.466, -1.59, 1.034],
  ["pearl", 48.795, 8, 3.545],
  ["bind", 1.91, -1.28, 1.75],
  ["pearl", -5.08, 10.91, -3.832],
] as const)("blocks measured %s prop contact only at its storey", (id,x,y,z) => {
  const probe = footprintAt(id);
  expect(probe(x,z,y)?.[4]).toBe(1);
  expect(probe(x,z,y+3)).toBeUndefined();
  expect(probe(x,z,y-3)).toBeUndefined();
});

function replayTerrain(id:string){
  const load=(file:string)=>JSON.parse(readFileSync("public/maps/"+id+"/"+file+".json","utf8"));
  registerPlacement(id,load("placement"));
  registerVision(id,load("vision"));
  return mapPovTerrain(id,load("pov-clearance"));
}

it.each([[2.75,-1.55,1.75],[2.1,-1.33,1.75],[95.75,2,2.75]])(
  "rejects the old Bind position in a player blocker at %s / %s / %s",(x,y,z)=>{
    const t=replayTerrain("bind");
    expect(agentGround(x,z,y,null,"bind")).toBeNull();
    expect(t.hitsSolid?.(x,z,y,2)).toBe(true);
    expect(t.floors(x,z)).not.toContain(y);
  });

it("transfers A Short to B Exit once and lets the player leave but not enter through the door",()=>{
  const t=replayTerrain("bind");
  const s=startPovMotion({x:94.25,y:2,z:5});
  const move=(heading:number,n:number)=>{
    for(let i=0;i<n;i++)advancePovMotion(s,{...input,forward:1,walk:true},headingToYaw(heading),t);
  };
  expect(agentGround(89,-24.67,5,null,"bind")).toBeCloseTo(5,1);
  move(270,40);
  expect(s.feet.x).toBe(89);
  expect(s.feet.z).toBeLessThanOrEqual(-17);
  expect(s.feet.z).toBeGreaterThan(-18);
  expect(s.lastStanding).toEqual(s.feet);
  move(270,260);
  expect(s.feet.z).toBeLessThan(-25.4);
  move(90,180);
  expect(s.feet.z).toBeLessThan(-24.67);
  expect(s.feet.z).toBeGreaterThan(-25);
  expect(t.transition?.({x:89,y:5.8,z:-24.68},89,-24.66)).toBe(false);
  expect(t.transition?.({x:91,y:2,z:4.32},91,4.3)).toBeUndefined();
});

it.each([90,135,180])("walks from the corrected portal label at %i degrees",heading=>{
  const t=replayTerrain("bind");
  const s=startPovMotion({x:94.25,y:2,z:5});
  for(let i=0;i<40;i++)advancePovMotion(s,{...input,forward:1,walk:true},headingToYaw(heading),t);
  expect(Math.hypot(s.feet.x-94.25,s.feet.z-5)).toBeCloseTo(1.013,2);
  expect(s.grounded).toBe(true);
});

it.each([45,90])("crosses the Pearl B Ramp mask at %i but stops at the pawn wall",heading=>{
  const t=replayTerrain("pearl");
  const s=startPovMotion({x:18.25,y:5.02,z:-40.25});
  for(let i=0;i<40;i++)advancePovMotion(s,{...input,forward:1,walk:true},headingToYaw(heading),t);
  expect(Math.hypot(s.feet.x-18.25,s.feet.z+40.25)).toBeCloseTo(1.013,2);
  expect(s.grounded).toBe(true);
  expect(s.feet.y).toBeCloseTo(5,1);
  for(let i=0;i<120;i++)advancePovMotion(s,{...input,forward:1,walk:true},headingToYaw(90),t);
  expect(s.feet.z).toBeLessThanOrEqual(-38.3765);
  expect(s.feet.z).toBeGreaterThan(-38.45);
  expect(t.hitsSolid?.(s.feet.x,-38.2,5,2)).toBe(true);
});

it("keeps the lower Breeze passage and rejects the decorative arch roof",()=>{
  const t=replayTerrain("breeze");
  expect(t.floors(96.75,-13)).toContain(6.14);
  expect(t.floors(96.75,-13)).not.toContain(12.52);
  expect(t.hitsSolid?.(96.75,-13.4,6.14,2)).toBe(true);
});

it("uses the mound and tile pawn slopes rather than their lower visual surfaces",()=>{
  expect(replayTerrain("lotus").floors(39.75,-25.25)).toContain(3.51);
  expect(replayTerrain("sunset").floors(-18.75,-19.25)[0]).toBeCloseTo(2.712,2);
});

it.each([
  { id: "bind", x: 3.5, y: -1.72, z: 2, heading: 135 },
  { id: "haven", x: 3.07, y: 2.73, z: -33.25, heading: 90 },
  { id: "pearl", x: 77, y: 3.33, z: -20.245, heading: 180 },
  { id: "breeze", x: 98.25, y: 6.05, z: -12.75, heading: 270 },
])("crosses the $id route seam in both directions", ({ id, x, y, z, heading }) => {
  const t = replayTerrain(id);
  const s = startPovMotion({ x, y, z });
  for (const direction of [heading, heading + 180]) {
    const start = { ...s.feet };
    for (let tick = 0; tick < 45; tick++) {
      advancePovMotion(s, { ...input, forward: 1, walk: true }, headingToYaw(direction), t);
      expect(s.grounded).toBe(true);
      expect(t.hitsSolid?.(s.feet.x, s.feet.z, s.feet.y, 2)).toBe(false);
    }
    expect(Math.hypot(s.feet.x - start.x, s.feet.z - start.z)).toBeGreaterThan(1.1);
    s.vx = s.vz = 0;
  }
  expect(Math.hypot(s.feet.x - x, s.feet.z - z)).toBeLessThan(0.02);
});
