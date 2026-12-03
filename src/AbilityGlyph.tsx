import {
  Group,
  Circle,
  Rect,
  Text,
  Line,
  Arrow,
  RegularPolygon,
  Wedge,
  Image as KImage,
} from "react-konva";
import { useEffect, useMemo, useState } from "react";
import { abilityDefinition } from "./abilities";
import { clamp, mapMeters, type Ability } from "./domain";
import { useBoard } from "./store";
import { mapDefinition } from "./maps";
import { abilityTexture } from "./ability-textures";
import { viewHeading } from "./board-coordinates";
import {
  directionDistance,
  directionHeading,
  resizedLength,
  coneAngle,
} from "./ability-geometry";

export default function AbilityGlyph({
  object: o,
  selected,
  scale = 1,
  flipped = false,
}: {
  object: Ability;
  selected: boolean;
  scale?: number;
  flipped?: boolean;
}) {
  const run = useBoard((s) => s.run),
    d = abilityDefinition(o.agentKey, o.slot)!;
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    let active = true;
    const i = new Image();
    i.onload = () => {
      if (active) setImage(i);
    };
    i.src = d.icon;
    return () => {
      active = false;
    };
  }, [d.icon]);
  const texture = useMemo(
    () => (d.texture ? abilityTexture(d.texture, d.color) : undefined),
    [d.texture, d.color],
  );
  const mapId = useBoard((s) => s.board.mapId);
  const units = mapMeters(1, mapId) * 1000;
  const r = o.radius * units,
    l = o.length * units,
    w = o.width * units,
    color = d.color;
  const top = d.forward ? -l : -l / 2,
    distance = directionDistance(d, o.length, units);
  const patch = (fields: Record<string, unknown>) =>
    run([{ type: "patch", id: o.id, fields }]);
  const stop = (e: any) => {
    e.cancelBubble = true;
  };
  const handle = {
    draggable: true,
    onMouseDown: stop,
    onTouchStart: stop,
    onDragStart: stop,
    onDragMove: stop,
  };
  const isRound = ["smoke", "texture", "field", "polygon"].includes(d.style);
  return (
    <>
      <Group
        rotation={viewHeading(
          o.heading,
          flipped,
          mapDefinition(mapId).clockwiseTurns,
        )}
      >
        {d.outerRadius && (
          <Circle
            radius={d.outerRadius * units}
            stroke="#b0bdcf"
            strokeWidth={1.3}
            opacity={0.45}
            fill="#a6b4c608"
          />
        )}
        {d.innerRadius && (
          <Circle
            radius={d.innerRadius * units}
            stroke="#ee8c9b"
            fill="#d56d8522"
            strokeWidth={1.5}
          />
        )}
        {d.style === "field" && (
          <Circle
            radius={r}
            stroke={color}
            strokeWidth={2}
            fill={color + "38"}
          />
        )}
        {(d.style === "texture" || d.style === "smoke") && (
          <KImage image={texture} x={-r} y={-r} width={r * 2} height={r * 2} />
        )}
        {d.style === "smoke" && (
          <Circle
            radius={r * 0.92}
            stroke={color}
            strokeWidth={1.2}
            opacity={0.7}
            shadowColor={color}
            shadowBlur={10}
          />
        )}
        {d.style === "polygon" && (
          <Group
            clipFunc={(ctx) => {
              ctx.beginPath();
              for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                const x = Math.cos(a) * r,
                  y = Math.sin(a) * r;
                i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
              }
              ctx.closePath();
            }}
          >
            <KImage
              image={texture}
              x={-r}
              y={-r}
              width={r * 2}
              height={r * 2}
            />
            <RegularPolygon
              sides={8}
              radius={r}
              rotation={0}
              stroke={color}
              strokeWidth={2}
            />
          </Group>
        )}
        {d.style === "rectangle" && (
          <>
            <Rect
              x={-w / 2}
              y={top}
              width={w}
              height={l}
              fill={color + "60"}
              stroke={color}
              strokeWidth={1.5}
            />
            {texture && (
              <KImage image={texture} x={-w / 2} y={top} width={w} height={l} />
            )}
          </>
        )}
        {d.style === "line" && (
          <Line
            points={[0, top, 0, top + l]}
            stroke={color}
            strokeWidth={Math.max(2, w)}
            hitStrokeWidth={16}
            lineCap="round"
          />
        )}
        {d.style === "double-line" &&
          [-1, 1].map((side) => (
            <Line
              key={side}
              points={[(side * w) / 2, top, (side * w) / 2, top + l]}
              stroke={color}
              strokeWidth={3}
              hitStrokeWidth={12}
            />
          ))}
        {d.style === "ice-wall" &&
          [0, 1, 2, 3].map((i) => (
            <Rect
              key={i}
              x={-w / 2}
              y={top + (i * l) / 4 + 1}
              width={w}
              height={Math.max(2, l / 4 - 2)}
              fill={color + "cc"}
              stroke="#c7fff2"
              strokeWidth={1.3}
              cornerRadius={2}
            />
          ))}
        {d.style === "cross" && (
          <>
            <Line
              points={[-l / 2, -l / 2, l / 2, l / 2]}
              stroke={color}
              strokeWidth={2.5}
            />
            <Line
              points={[-l / 2, l / 2, l / 2, -l / 2]}
              stroke={color}
              strokeWidth={2.5}
            />
            {[-1, 1].flatMap((x) =>
              [-1, 1].map((y) => (
                <Circle
                  key={`${x}:${y}`}
                  x={(x * l) / 2}
                  y={(y * l) / 2}
                  radius={4}
                  fill={color}
                  stroke="#e6f2ff"
                />
              )),
            )}
          </>
        )}
        {d.style === "cone" && (
          <Wedge
            radius={l}
            angle={coneAngle(o.length, o.width)}
            rotation={-90 - coneAngle(o.length, o.width) / 2}
            fill={color + "55"}
            stroke={color}
            strokeWidth={1.5}
          />
        )}
        {d.style === "device" && d.facing && (
          <Arrow
            points={[0, 0, 0, -distance]}
            stroke={o.agentKey === "Killjoy" ? "#ed8a8a" : "#8ae0a5"}
            fill="#8ae0a5"
            strokeWidth={2}
            pointerLength={8}
            pointerWidth={8}
          />
        )}
        {d.style === "device" && (
          <Rect
            x={-8}
            y={-8}
            width={16}
            height={16}
            fill={color}
            stroke="#e8f0f5"
            cornerRadius={3}
          />
        )}
        {d.facing && selected && (
          <RegularPolygon
            {...handle}
            x={0}
            y={-distance}
            sides={4}
            radius={7 / scale}
            fill="#f18ca5"
            stroke="#fff"
            strokeWidth={1 / scale}
            onDragEnd={(e) => {
              stop(e);
              const p = e.target.position();
              patch({ heading: directionHeading(o.heading, p.x, p.y) });
              e.target.position({ x: 0, y: -distance });
            }}
          />
        )}
        {selected && d.shape === "wall" && (
          <Circle
            {...handle}
            x={0}
            y={-distance - 18 / scale}
            radius={4 / scale}
            fill="#fff"
            stroke={color}
            strokeWidth={1 / scale}
            onDragEnd={(e) => {
              stop(e);
              const p = e.target.position();
              patch({ length: resizedLength(d, p.x, p.y + 18 / scale, units) });
              e.target.position({ x: 0, y: -distance - 18 / scale });
            }}
          />
        )}
        {selected && isRound && (
          <Circle
            {...handle}
            x={r}
            radius={5 / scale}
            fill="#fff"
            stroke={color}
            strokeWidth={1 / scale}
            onDragEnd={(e) => {
              stop(e);
              const p = e.target.position();
              patch({
                radius:
                  Math.round(
                    clamp(Math.hypot(p.x, p.y) / units, 0.05, 30) * 100,
                  ) / 100,
              });
              e.target.position({ x: r, y: 0 });
            }}
          />
        )}
      </Group>
      {isRound || d.shape === "wall" ? (
        <Circle
          radius={(selected ? 4 : 2.5) / scale}
          fill="#ffffff"
          stroke={color}
          strokeWidth={1 / scale}
        />
      ) : (
        <Group
          scaleX={Math.max(1, 0.65 / scale)}
          scaleY={Math.max(1, 0.65 / scale)}
        >
          {(selected || d.style === "icon" || d.style === "device") && (
            <Circle
              radius={13}
              fill="#101a28"
              opacity={0.82}
              stroke={selected ? "#fff" : undefined}
              strokeWidth={1.5}
            />
          )}
          <KImage
            image={image}
            x={-10}
            y={-10}
            width={20}
            height={20}
            listening={false}
          />
          {selected && (
            <Text
              text={d.key}
              x={8}
              y={9}
              fontSize={9}
              fill="#fff"
              fontStyle="bold"
              listening={false}
            />
          )}
        </Group>
      )}
      {selected && (
        <Text
          text={o.label}
          x={-90}
          y={isRound ? r + 10 : 26}
          width={180}
          align="center"
          fontSize={12}
          fill="#fff"
          shadowColor="#000"
          shadowBlur={5}
          listening={false}
        />
      )}
    </>
  );
}
