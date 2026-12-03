import { clamp, normalizeHeading } from "./domain";
import type { VisualProfile } from "./ability-visuals";
export function coneAngle(length: number, width: number) {
  return (2 * Math.atan2(width / 2, length) * 180) / Math.PI;
}
// Seven board units per meter; coordinates here are local to a rotated glyph.
export function directionDistance(
  profile: VisualProfile,
  length: number,
  units = 7,
) {
  return Math.max(24, length * units * (profile.forward ? 1 : 0.5));
}
export function directionHeading(heading: number, x: number, y: number) {
  return Math.hypot(x, y) < 1
    ? heading
    : normalizeHeading(heading + (Math.atan2(x, -y) * 180) / Math.PI);
}
export function resizedLength(
  profile: VisualProfile & { minLength?: number; maxLength?: number },
  x: number,
  y: number,
  units = 7,
) {
  return clamp(
    Math.round((Math.hypot(x, y) / units / (profile.forward ? 1 : 0.5)) * 10) /
      10,
    profile.minLength ?? 0.1,
    profile.maxLength ?? 80,
  );
}
