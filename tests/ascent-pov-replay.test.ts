import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { headingToYaw } from "../src/domain";
import { agentFloors } from "../src/placement";
import {
  advancePovMotion,
  mapPovTerrain,
  startPovMotion,
  type Feet,
  type PovMotion,
} from "../src/viewer/pov-movement";

const clearance = JSON.parse(
  readFileSync(
    new URL("../public/maps/ascent/pov-clearance.json", import.meta.url),
    "utf8",
  ),
);
const terrain = mapPovTerrain("ascent", clearance);

function replay(
  start: Feet | PovMotion,
  heading: number,
  ticks: number,
  minY: number,
  controls: {
    jumpAt?: number;
    tuckAt?: number;
    walk?: boolean;
    startAt?: number;
    stopAt?: number;
    checkSolid?: boolean;
  } = {},
) {
  if (!("feet" in start)) {
    expect(
      agentFloors(start.x, start.z, "ascent").some(
        (y) => Math.abs(y - start.y) < 0.1,
      ),
    ).toBe(true);
  }
  const state = "feet" in start ? start : startPovMotion(start);
  const initialY = state.feet.y;
  const yaw = headingToYaw(heading);
  let lowest = initialY;
  let highest = initialY;
  for (let tick = 0; tick < ticks; tick++) {
    advancePovMotion(
      state,
      {
        forward: Number(
          tick >= (controls.startAt ?? 0) && tick < (controls.stopAt ?? ticks),
        ),
        right: 0,
        walk: controls.walk ?? false,
        crouch: tick >= (controls.tuckAt ?? ticks),
        jump: tick === controls.jumpAt,
      },
      yaw,
      terrain,
    );
    if (controls.checkSolid) {
      const { x, y, z } = state.feet;
      expect(terrain.hitsSolid?.(x, z, y, 1.4)).toBe(false);
    }
    lowest = Math.min(lowest, state.feet.y);
    highest = Math.max(highest, state.feet.y);
  }
  expect(lowest).toBeGreaterThanOrEqual(minY);
  expect(state.grounded).toBe(true);
  if (controls.jumpAt !== undefined)
    expect(highest).toBeGreaterThan(initialY + 0.18);
  return state;
}

it("runs across the paving in front of the A switch door without falling", () => {
  const { feet: end } = replay({ x: 52, y: 4, z: -62.5 }, 180, 180, 3.9);
  expect(end.x).toBeLessThan(49.7);
  expect(end.x).toBeGreaterThan(49);
});

it.each([
  {
    name: "A Site to Tree",
    start: { x: 52, y: 4, z: -60 },
    heading: 180,
    portalX: 48.75,
  },
  {
    name: "Tree to A Site",
    start: { x: 46.5, y: 4, z: -60 },
    heading: 0,
    portalX: 48.75,
  },
  {
    name: "B Site to Market",
    start: { x: -6.5, y: 3, z: -75.5 },
    heading: 0,
    portalX: -3.95,
  },
  {
    name: "Market to B Site",
    start: { x: -2, y: 3, z: -75.5 },
    heading: 180,
    portalX: -3.95,
  },
])(
  "walks through the open switch door from $name",
  ({ start, heading, portalX }) => {
    const { feet: end } = replay(start, heading, 144, start.y - 0.12, {
      walk: true,
    });
    const direction = heading === 0 ? 1 : -1;
    expect((end.x - portalX) * direction).toBeGreaterThan(0.35);
  },
);

it("jumps diagonally from paving through the A switch doorway", () => {
  const { feet: end } = replay({ x: 52, y: 4, z: -62.5 }, 160, 130, 3.9, {
    jumpAt: 6,
  });
  expect(end.x).toBeLessThan(48.5);
});

it("ascends to the Mid Market side landing and walks back down", () => {
  const upper = replay({ x: 9, y: 2.86, z: -91.5 }, 90, 85, 2.77);
  expect(upper.feet.y).toBeCloseTo(3, 1);
  expect(upper.feet.z).toBeGreaterThan(-89.4);
  const { feet: lower } = replay(upper, 270, 140, 2.77, { walk: true });
  expect(lower.z).toBeLessThan(-92);
  expect(lower.y).toBeCloseTo(2.86, 1);
});

it("lands on the higher paving after jumping diagonally uphill", () => {
  const { feet: end } = replay({ x: 8.5, y: 2.76, z: -91.5 }, 45, 100, 2.68, {
    jumpAt: 5,
  });
  expect(end.x).toBeGreaterThan(10);
  expect(end.y).toBeCloseTo(3, 1);
});

it.each([
  [9, 270],
  [10.5, 270],
  [13.875, 270],
  [9, 285],
  [13.25, 255],
])("climbs the Mid Bottom stone steps at X=%s and heading %s", (x, heading) => {
  const { feet } = replay({ x, y: 2, z: -62 }, heading, 130, 1.98);
  expect(feet.z).toBeLessThan(-67.5);
  expect(feet.y).toBeCloseTo(3, 1);
});

it("holds both stair lips through a jump and a continuous return downhill", () => {
  const upper = replay({ x: 11, y: 2, z: -62 }, 270, 135, 1.98, { jumpAt: 21 });
  expect(upper.feet.z).toBeLessThan(-67.5);
  expect(upper.feet.y).toBeCloseTo(3, 1);
  const lower = replay(upper, 90, 210, 1.97, { walk: true });
  expect(lower.feet.z).toBeGreaterThan(-62.8);
  expect(lower.feet.y).toBeCloseTo(2, 1);
});

it("provides uninterrupted placement support over both missing riser rows", () => {
  let previous = 2;
  for (let sample = 0; sample <= 84; sample++) {
    const z = -63.02 - sample * 0.025;
    const floor = agentFloors(10.5, z, "ascent").find(
      (y) => y >= 2 && y <= 3.05,
    );
    expect(floor).toBeDefined();
    expect(floor!).toBeGreaterThan(previous);
    expect(floor! - previous).toBeLessThan(0.04);
    previous = floor!;
  }
  expect(previous).toBeGreaterThan(2.95);
});

it.each([false, true])(
  "crosses decorative grass props up to the masonry wall (jump: %s)",
  (jump) => {
    const { feet } = replay({ x: 6.75, y: 2, z: -57 }, 90, 150, 1.95, {
      jumpAt: jump ? 8 : undefined,
    });
    expect(feet.z).toBeGreaterThan(-55.5);
    expect(feet.z).toBeLessThan(-55.15);
    expect(feet.y).toBeCloseTo(2.02, 1);
    const bench = agentFloors(6.75, -55.5, "ascent");
    expect(bench.some((y) => Math.abs(y - 2.02) < 0.03)).toBe(true);
    expect(bench.some((y) => y >= 2.44 && y <= 3.15)).toBe(false);
  },
);

it.each([270, 208])(
  "holds the Mid Bottom bench corner at heading %s",
  (heading) => {
    const { feet: end } = replay(
      { x: 6.5, y: 2.01, z: -52 },
      heading,
      360,
      1.95,
    );
    if (heading === 270) expect(end.z).toBeGreaterThan(-52.5);
    else expect(end.x).toBeLessThan(5.7);
    expect(end.y).toBeLessThan(2.2);
  },
);

it("lands on the grass after jumping into the Mid Bottom obstacle", () => {
  const { feet: end } = replay({ x: 6.5, y: 2.01, z: -52 }, 270, 145, 1.95, {
    jumpAt: 5,
  });
  expect(end.z).toBeGreaterThan(-52.5);
  expect(end.y).toBeCloseTo(2.01, 1);
});

it.each([false, true])(
  "lands on A Site paving beneath the crate (jump: %s)",
  (jump) => {
    const { feet: end } = replay(
      { x: 62, y: 7, z: -72.75 },
      90,
      jump ? 177 : 137,
      4.92,
      { jumpAt: jump ? 1 : undefined },
    );
    expect(end.z).toBeGreaterThan(-67.5);
    expect(end.y).toBeCloseTo(5, 1);
  },
);

it("keeps the Mid Bottom obstacle solid for placement and POV", () => {
  expect(
    agentFloors(7, -53, "ascent").some((y) => Math.abs(y - 2) < 0.25),
  ).toBe(false);
  expect(terrain.hitsSolid?.(7, -53, 2, 2)).toBe(true);
  expect(terrain.hitsSolid?.(7, -53, 5.92, 2)).toBe(false);
});

it("supports both a stationary A Site crate rim and the paving below it", () => {
  const rim = replay({ x: 61.875, y: 7, z: -72.025 }, 247.5, 160, 6.97, {
    stopAt: 12,
    walk: true,
  });
  expect(rim.feet.x).toBeLessThan(62);
  expect(rim.feet.y).toBeCloseTo(7, 2);
  const hop = replay(rim, 247.5, 135, 6.97, { stopAt: 0, jumpAt: 0 });
  const ground = replay(hop, 247.5, 190, 4.97, { stopAt: 30, walk: true });
  expect(ground.feet.y).toBeCloseTo(5, 2);
});

it("supports a jump beside the masonry at the eastern foot of the Mid Bottom steps", () => {
  const { feet } = replay({ x: 14.625, y: 2, z: -62.375 }, 337.5, 245, 1.96, {
    stopAt: 35,
    jumpAt: 0,
  });
  expect(feet.x).toBeGreaterThan(15.25);
  expect(feet.y).toBeCloseTo(2, 1);
});

it("retains the stone paving beside the defender-side grass boundary", () => {
  const { feet } = replay({ x: -15.5, y: 1, z: -94.5 }, 180, 180, 0.96);
  expect(feet.x).toBeLessThan(-15.6);
  expect(feet.y).toBeCloseTo(1, 1);
});

it("lands on the lower stone tier after leaving the Market-side steps", () => {
  const { feet } = replay({ x: -7.625, y: 3, z: -77.125 }, 270, 235, 1.97, {
    stopAt: 21,
    jumpAt: 6,
  });
  expect(feet.z).toBeLessThan(-78.4);
  expect(feet.y).toBeCloseTo(2, 1);
});

it("keeps the foot supported against the lower B Site perimeter", () => {
  const { feet } = replay({ x: -32, y: -1, z: -70.5 }, 90, 235, -1.39, {
    stopAt: 70,
    walk: true,
  });
  expect(feet.z).toBeGreaterThan(-69);
  expect(feet.y).toBeCloseTo(-1.33, 2);
});

it("runs over the paving between the A Site planter and the wooden door", () => {
  const { feet } = replay({ x: 64.75, y: 4, z: -61.75 }, 0, 205, 3.92);
  expect(feet.x).toBeGreaterThan(69);
  expect(feet.x).toBeLessThan(71.1);
  expect(feet.y).toBeCloseTo(4, 1);
});

it("can stop on the paving after crossing the seam beside the planter", () => {
  const { feet } = replay({ x: 64.75, y: 4, z: -61.5 }, 0, 160, 3.92, {
    stopAt: 50,
  });
  expect(feet.x).toBeGreaterThan(66.25);
  expect(feet.x).toBeLessThan(68.5);
  expect(feet.y).toBeCloseTo(4, 1);
});

it("crosses the measured grass surface west of the Market approach", () => {
  const { feet } = replay({ x: 4, y: 3, z: -90 }, 180, 155, 2.97, {
    stopAt: 70,
    walk: true,
  });
  expect(feet.x).toBeLessThan(2);
  expect(feet.y).toBeCloseTo(3, 2);
});

it.each([undefined, 17])(
  "keeps the eastern cliff inside the surveyed floor (jump: %s)",
  (jumpAt) => {
    const edge = replay({ x: 37, y: 0.05, z: -9 }, 180, 215, 0, { jumpAt });
    expect(edge.feet.x).toBeGreaterThan(36.3);
    expect(edge.feet.x).toBeLessThan(36.5);
    const inland = replay(edge, 0, 145, 0, { stopAt: 28, walk: true });
    expect(inland.feet.x).toBeGreaterThan(36.8);
  },
);

it("lands on the real lower paving when leaving the spawn terrace", () => {
  const { feet } = replay({ x: 5.5, y: 3.37, z: 16.5 }, 45, 155, 2.85, {
    stopAt: 70,
    walk: true,
  });
  expect(feet.z).toBeGreaterThan(17.4);
  expect(feet.y).toBeCloseTo(2.89, 2);
});

it("keeps ordinary jumps outside the A Lobby wooden crate body", () => {
  const { feet } = replay({ x: 45.8, y: 4, z: -27.6 }, 0, 150, 3.94, {
    jumpAt: 7,
    checkSolid: true,
  });
  expect(feet.x).toBeLessThan(46.2);
  expect(feet.y).toBeCloseTo(4, 2);
});

it("accepts Space and Ctrl together while pressing against the small crate", () => {
  const { feet } = replay({ x: 45.7075, y: 4, z: -27.6116 }, 0, 230, 3.97, {
    jumpAt: 90,
    tuckAt: 90,
    stopAt: 170,
    checkSolid: true,
  });
  expect(feet.x).toBeGreaterThan(46.5);
  expect(feet.y).toBeCloseTo(4.99, 2);
});

it("crouch-jumps from A Lobby paving to both wooden crates and jumps back down", () => {
  const small = replay({ x: 45.8, y: 4, z: -27.6 }, 0, 160, 3.97, {
    jumpAt: 7,
    tuckAt: 8,
    stopAt: 80,
    checkSolid: true,
  });
  expect(small.feet.x).toBeGreaterThan(46.6);
  expect(small.feet.y).toBeCloseTo(4.99, 2);

  const large = replay(small, 345, 185, 4.95, {
    startAt: 24,
    jumpAt: 29,
    tuckAt: 30,
    stopAt: 91,
    checkSolid: true,
  });
  expect(large.feet.x).toBeGreaterThan(47.5);
  expect(large.feet.y).toBeCloseTo(5.98, 1);

  const { feet } = replay(large, 135, 220, 3.94, {
    startAt: 24,
    jumpAt: 29,
    stopAt: 136,
    checkSolid: true,
  });
  expect(feet.y).toBeCloseTo(4, 1);
});

it("crouch-jumps onto the A Lobby bike seat and lands on the paving after dismounting", () => {
  const seat = replay({ x: 48.964, y: 4, z: -35.124 }, 285, 160, 3.96, {
    jumpAt: 5,
    tuckAt: 6,
    stopAt: 45,
    checkSolid: true,
  });
  expect(seat.feet.x).toBeCloseTo(49.3, 1);
  expect(seat.feet.z).toBeCloseTo(-36.38, 1);
  expect(seat.feet.y).toBeCloseTo(4.78, 2);

  const { feet } = replay(seat, 180, 160, 3.95, {
    startAt: 24,
    stopAt: 85,
    checkSolid: true,
  });
  expect(feet.x).toBeLessThan(47.5);
  expect(feet.y).toBeCloseTo(4, 1);
});

it.each([
  ["green crate", 25.98, -24.01, 5.99],
  ["metal crate", 10.98, -36, 6],
  ["stone cover", 68, -56, 5.94],
] as const)(
  "supports the %s top without allowing a character inside",
  (_name, x, z, y) => {
    expect(
      agentFloors(x, z, "ascent").some((floor) => Math.abs(floor - y) < 0.07),
    ).toBe(true);
    expect(terrain.hitsSolid?.(x, z, y - 0.3, 2)).toBe(true);
    expect(terrain.hitsSolid?.(x, z, y, 2)).toBe(false);
  },
);

it.each([true, false])(
  "climbs the stepped paving from both diagonals and returns (walk=%s)",
  (walk) => {
    const controls = { walk, stopAt: walk ? 130 : 86, checkSolid: true };
    for (const heading of [-90, -85, -95]) {
      const up = replay({ x: -10, y: 1, z: -36 }, heading, 180, 1, controls);
      expect(up.feet.z).toBeLessThan(-40);
      expect(up.feet.y).toBeCloseTo(2);
      const down = replay(up, heading + 180, 180, 1, controls);
      expect(down.feet.z).toBeGreaterThan(-36.2);
      expect(down.feet.y).toBeCloseTo(1);
    }
  },
);

it.each([
  [-7, 2.4, -80],
  [-20.5, 0.4, -84],
  [-13, 1.51, -42.5],
])(
  "descends the x-axis stair from %s without catching the last tread",
  (x, y, z) => {
    for (const walk of [false, true]) {
      const state = replay({ x, y, z }, 180, 90, y - 2.1, {
        walk,
        checkSolid: true,
      });
      expect(state.feet.x).toBeLessThan(x - 1);
      expect(state.feet.y).toBeLessThan(y - 0.3);
    }
  },
);
it.each([
  [-7, 2.4, -80, 3, 1],
  [-20.5, 0.4, -84, 1, -1],
  [-13, 1.51, -42.5, 2, 1],
])(
  "reaches both landings on the Ascent stair at x=%s",
  (x, y, z, top, bottom) => {
    for (const walk of [false, true])
      for (const jump of [false, true])
        for (const heading of [0, 180]) {
          const s = replay({ x, y, z }, heading, 165, bottom - 0.05, {
            walk,
            stopAt: 70,
            jumpAt: jump ? 5 : undefined,
            checkSolid: true,
          });
          expect((s.feet.x - x) * (heading === 0 ? 1 : -1)).toBeGreaterThan(
            1.4,
          );
          expect(
            Math.abs(s.feet.y - (heading === 0 ? top : bottom)),
          ).toBeLessThan(0.03);
        }
  },
);
