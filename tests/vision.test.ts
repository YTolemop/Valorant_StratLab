import { expect, it } from "vitest";
import { HORIZONTAL_FOV, viewPoint } from "../src/board-coordinates";
import { headingToYaw, mapMeters, toMap } from "../src/domain";
import { visionPolygon } from "../src/vision";

it("centers the 2D cone on the same heading as the 3D camera", () => {
  const heading = 31;
  const points = visionPolygon(57, -64, 6.67, heading);
  const rays = points.slice(2);
  const angles = [];
  for (let i = 0; i < rays.length; i += 2) {
    angles.push((Math.atan2(rays[i + 1], rays[i]) * 180) / Math.PI);
  }
  expect(angles[0]).toBeCloseTo(heading - HORIZONTAL_FOV / 2);
  expect(angles.at(-1)).toBeCloseTo(heading + HORIZONTAL_FOV / 2);
  expect(angles[(angles.length - 1) / 2]).toBeCloseTo(heading);

  const yaw = headingToYaw(heading);
  const origin = toMap(57, -64);
  const forward = toMap(57 - Math.sin(yaw), -64 - Math.cos(yaw));
  for (const flipped of [false, true]) {
    const a = viewPoint(origin.u, origin.v, flipped);
    const b = viewPoint(forward.u, forward.v, flipped);
    const sign = flipped ? -1 : 1;
    expect(((b.x - a.x) * sign) / mapMeters(1)).toBeCloseTo(
      Math.cos((heading * Math.PI) / 180),
    );
    expect(((b.y - a.y) * sign) / mapMeters(1)).toBeCloseTo(
      Math.sin((heading * Math.PI) / 180),
    );
  }
});

it("clips the B approach's view at the nearby wall and leaves the open direction longer", () => {
  const centerRay = (heading: number) =>
    Math.hypot(...visionPolygon(-23, -65, 2.77, heading).slice(98, 100));
  expect(centerRay(90)).toBeLessThan(1.5);
  expect(centerRay(180)).toBeGreaterThan(10);
});
