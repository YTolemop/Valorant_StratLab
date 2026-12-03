import { useMemo } from "react";
import { boardRotation, viewPoint } from "../board-coordinates";
import { toMap } from "../domain";
import { mapDefinition } from "../maps";
import { visionPolygon } from "../vision";

export type PovPose = { x: number; z: number; eyeY: number; heading: number };

export function PovMinimap({
  pose,
  mapId,
  flipped,
  label,
}: {
  pose: PovPose;
  mapId: string;
  flipped: boolean;
  label: string;
}) {
  const { clockwiseTurns } = mapDefinition(mapId);
  const project = (x: number, z: number) => {
    const { u, v } = toMap(x, z, mapId);
    const point = viewPoint(u, v, flipped, clockwiseTurns);
    return { x: point.x * 1000, y: point.y * 1000 };
  };
  const position = project(pose.x, pose.z);
  const direction = (pose.heading * Math.PI) / 180;
  const ahead = project(
    pose.x + 2 * Math.cos(direction),
    pose.z + 2 * Math.sin(direction),
  );
  const angle =
    (Math.atan2(ahead.y - position.y, ahead.x - position.x) * 180) / Math.PI;
  const offsets = useMemo(
    () => visionPolygon(pose.x, pose.z, pose.eyeY, pose.heading, mapId),
    [pose.x, pose.z, pose.eyeY, pose.heading, mapId],
  );
  const vertices: string[] = [];
  for (let i = 0; i < offsets.length; i += 2) {
    const p = project(pose.x + offsets[i], pose.z + offsets[i + 1]);
    vertices.push(`${p.x},${p.y}`);
  }
  return (
    <svg
      className="pov-minimap"
      role="img"
      aria-label={label}
      data-eye-y={pose.eyeY}
      viewBox="0 0 1000 1000"
    >
      <image
        href={`/maps/${mapId}/minimap.png`}
        width={1000}
        height={1000}
        transform={`rotate(${boardRotation(clockwiseTurns, flipped) * 90} 500 500)`}
      />
      <polygon
        points={vertices.join(" ")}
        fill="#65ddc94d"
        stroke="#65ddc9"
        strokeWidth={4}
      />
      <path
        d="M20 0 L-15 -12 L-9 0 L-15 12 Z"
        transform={`translate(${position.x} ${position.y}) rotate(${angle})`}
        fill="#fff"
        stroke="#111"
        strokeWidth={6}
      />
    </svg>
  );
}
