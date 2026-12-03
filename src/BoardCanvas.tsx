import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { KonvaEventObject } from "konva/lib/Node";
import {
  Stage,
  Layer,
  Image as KImage,
  Group,
  Circle,
  Line,
  Arrow,
  Rect,
  Text,
} from "react-konva";
import { useBoard } from "./store";
import {
  clamp,
  abilityStock,
  abilityCaster,
  toWorld,
  toMap,
  mapMeters,
  normalizeHeading,
  makeAbility,
  type Entity,
  type Agent,
  type Ability,
} from "./domain";
import AbilityGlyph from "./AbilityGlyph";
import { abilityDefinition } from "./abilities";
import agents from "./agents.json";
import { agentGround } from "./placement";
import { visionPolygon } from "./vision";
import { useLocale, usePreferences } from "./locale";
import ascentCallouts from "./ascent-callouts.json";
import authoredLabelPositions from "./map-label-positions.json";
import { mapDefinition } from "./maps";
import {
  viewPoint as project,
  boardPoint as unproject,
  viewHeading,
  boardRotation,
} from "./board-coordinates";
const colors = { attack: "#ff9975", defense: "#65ddc9" };
// Market and Pizza have almost the same Y on the rotated minimap.
const calloutOffsets: Record<string, number> = {
  "Mid Market": -10,
  "Mid Pizza": 9,
};
function useImage(url: string) {
  const [im, set] = useState<HTMLImageElement>();
  useEffect(() => {
    const i = new Image();
    i.onload = () => set(i);
    i.src = url;
    return () => {
      i.onload = null;
    };
  }, [url]);
  return im;
}
function Portrait({ url }: { url: string }) {
  const image = useImage(url);
  return (
    <KImage
      image={image}
      x={-16}
      y={-16}
      width={32}
      height={32}
      listening={false}
    />
  );
}

function AgentVision({
  agent,
  flipped,
  selected,
  mapId,
}: {
  agent: Agent;
  flipped: boolean;
  selected: boolean;
  mapId: string;
}) {
  const { clockwiseTurns } = mapDefinition(mapId);
  const { x, z } = toWorld(agent.u, agent.v, mapId);
  const ground = agentGround(x, z, agent.surfaceY, null, mapId);
  const points = useMemo(
    () =>
      ground === null
        ? []
        : visionPolygon(
            x,
            z,
            ground + agent.eyeHeight,
            agent.heading,
            mapId,
          ).map((distance) => mapMeters(distance, mapId) * 1000),
    [x, z, ground, agent.eyeHeight, agent.heading, mapId],
  );
  if (!points.length) return null;

  const { x: boardX, y: boardY } = project(
    agent.u,
    agent.v,
    flipped,
    clockwiseTurns,
  );
  const color = colors[agent.team];
  return (
    <Line
      name="agent-vision"
      x={boardX * 1000}
      y={boardY * 1000}
      rotation={(boardRotation(clockwiseTurns, flipped) - 1) * 90}
      points={points}
      closed
      fill={color + (selected ? "44" : "25")}
      stroke={color + (selected ? "bb" : "60")}
      strokeWidth={selected ? 2 : 1.5}
      listening={false}
    />
  );
}
export default function BoardCanvas({
  trash,
}: {
  trash: RefObject<HTMLButtonElement | null>;
}) {
  const { language, t } = useLocale();
  const showCallouts = usePreferences((state) => state.callouts);
  const s = useBoard(),
    host = useRef<HTMLDivElement>(null),
    stage = useRef<any>(null),
    [size, setSize] = useState({ width: 800, height: 700 }),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [aim, setAim] = useState<{ id: string; heading: number } | null>(null),
    [drawing, setDrawing] = useState<Entity | null>(null);
  const flipped = s.team === "defense";
  const mapId = s.board.mapId;
  const { clockwiseTurns, callouts } = mapDefinition(mapId);
  const rotation = boardRotation(clockwiseTurns, flipped);
  const viewPoint = (u: number, v: number) =>
    project(u, v, flipped, clockwiseTurns);
  const boardPoint = (x: number, y: number) =>
    unproject(x, y, flipped, clockwiseTurns);
  const mapCallouts = useMemo(() => {
    const positions: Record<string, Record<string, number[]>> = authoredLabelPositions;
    return (callouts ?? ascentCallouts).map((point) => {
      const authored = positions[mapId]?.[point.en];
      const [x, z] = authored ?? [point.x, point.y];
      return { ...point, ...toMap(x / 100, z / 100, mapId), authored: !!authored };
    });
  }, [callouts, mapId]);
  const map = useImage(`/maps/${s.board.mapId}/minimap.png`);
  const panning = useRef<{
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) =>
      setSize({ width: e.contentRect.width, height: e.contentRect.height }),
    );
    ro.observe(host.current!);
    return () => ro.disconnect();
  }, []);
  const scale =
    (Math.max(1, Math.min(size.width, size.height)) / 1000) * 0.95 * zoom;
  const noteScale = Math.max(1, 0.8 / scale);
  const offset = {
    x: (size.width - 1000 * scale) / 2 + pan.x,
    y: (size.height - 1000 * scale) / 2 + pan.y,
  };
  const point = () => {
    const p = stage.current?.getPointerPosition();
    return p
      ? boardPoint(
          clamp((p.x - offset.x) / scale / 1000),
          clamp((p.y - offset.y) / scale / 1000),
        )
      : { u: 0.5, v: 0.5 };
  };
  const patch = (id: string, fields: Record<string, unknown>) =>
    s.run([{ type: "patch", id, fields }]);
  const pointerHeading = (agent: Agent) => {
    const p = point();
    return normalizeHeading(
      (Math.atan2(p.u - agent.u, -(p.v - agent.v)) * 180) / Math.PI,
    );
  };
  const armedAbility =
    s.tool === "ability"
      ? abilityDefinition(s.agentKey, s.abilitySlot)
      : undefined;
  const caster = armedAbility?.castRange
    ? abilityCaster(s.board.objects, s.agentKey, s.team)
    : undefined;
  const castCenter = caster && viewPoint(caster.u, caster.v);
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const data = JSON.parse(
        e.dataTransfer.getData("application/tactical-object"),
      );
      if (!agents.some((a) => a.key === data.agentKey)) return;
      const bounds = host.current!.getBoundingClientRect();
      const { u, v } = boardPoint(
        clamp((e.clientX - bounds.left - offset.x) / scale / 1000),
        clamp((e.clientY - bounds.top - offset.y) / scale / 1000),
      );
      let o: Entity;
      if (data.kind === "ability") {
        if (!abilityDefinition(data.agentKey, data.slot)?.available) return;
        const owner = abilityCaster(s.board.objects, data.agentKey, s.team);
        o = makeAbility(
          data.agentKey,
          data.slot,
          u,
          v,
          s.team,
          owner?.id ?? null,
        );
      } else if (data.kind === "agent")
        o = {
          id: crypto.randomUUID(),
          kind: "agent",
          agentKey: data.agentKey,
          u,
          v,
          team: s.team,
          label: data.agentKey,
          heading: 0,
          surfaceY: null,
          eyeHeight: 1.75,
        };
      else return;
      if (s.run([{ type: "add", object: o }]))
        s.set({ selected: o.id, agentKey: data.agentKey, tool: "select" });
    } catch {
      s.set({ notice: "無法放置此物件" });
    }
  };
  const down = (e: any) => {
    if (e.evt.button === 1 || e.evt.button === 2) {
      e.evt.preventDefault();
      panning.current = {
        x: e.evt.clientX,
        y: e.evt.clientY,
        startX: pan.x,
        startY: pan.y,
      };
      return;
    }
    if (s.tool === "select") {
      if (e.target === stage.current || e.target.attrs.name === "map")
        s.set({ selected: null });
      return;
    }
    const p = point(),
      base = { id: crypto.randomUUID(), ...p, label: "", team: s.team };
    let o: Entity;
    if (s.tool === "ability") {
      if (!abilityDefinition(s.agentKey, s.abilitySlot)?.available) {
        s.set({ tool: "select" });
        return;
      }
      const owner = abilityCaster(s.board.objects, s.agentKey, s.team);
      o = makeAbility(
        s.agentKey,
        s.abilitySlot as Ability["slot"],
        p.u,
        p.v,
        s.team,
        owner?.id ?? null,
      );
    } else if (s.tool === "agent")
      o = {
        ...base,
        kind: "agent",
        agentKey: s.agentKey,
        label: s.agentKey,
        heading: 0,
        surfaceY: null,
        eyeHeight: 1.75,
      };
    else if (s.tool === "smoke")
      o = {
        ...base,
        kind: "smoke",
        label: "煙霧",
        radius: 3.5,
        surfaceY: null,
      };
    else if (s.tool === "arrow") {
      setDrawing({
        ...base,
        kind: "arrow",
        label: "進攻路線",
        endU: p.u,
        endV: p.v,
      });
      return;
    } else {
      setDrawing({
        ...base,
        kind: "pen",
        label: "手繪標記",
        points: [
          [p.u, p.v],
          [p.u, p.v],
        ],
      });
      return;
    }
    if (!s.run([{ type: "add", object: o }])) return;
    const canRepeat =
      o.kind === "ability" &&
      abilityStock(
        useBoard.getState().board.objects,
        o.agentKey,
        o.slot,
        o.team,
      ).remaining > 0;
    s.set({
      selected: o.id,
      tool: e.evt.shiftKey && canRepeat ? s.tool : "select",
    });
  };
  const move = (e: any) => {
    if (panning.current) {
      const p = panning.current;
      setPan({
        x: p.startX + e.evt.clientX - p.x,
        y: p.startY + e.evt.clientY - p.y,
      });
      return;
    }
    if (!drawing) return;
    const p = point();
    if (drawing.kind === "arrow")
      setDrawing({ ...drawing, endU: p.u, endV: p.v });
    if (drawing.kind === "pen" && drawing.points.length < 600)
      setDrawing({ ...drawing, points: [...drawing.points, [p.u, p.v]] });
  };
  const up = () => {
    panning.current = null;
    if (drawing) {
      if (s.run([{ type: "add", object: drawing }]))
        s.set({ selected: drawing.id, tool: "select" });
      setDrawing(null);
    }
  };
  const overTrash = (event: MouseEvent | TouchEvent) => {
    const bounds = trash.current?.getBoundingClientRect();
    const pointer = "changedTouches" in event ? event.changedTouches[0] : event;
    return (
      !!bounds &&
      !!pointer &&
      pointer.clientX >= bounds.left &&
      pointer.clientX <= bounds.right &&
      pointer.clientY >= bounds.top &&
      pointer.clientY <= bounds.bottom
    );
  };
  const dragObject = (o: Entity) => ({
    draggable: s.tool === "select" && o.id !== drawing?.id,
    onDragMove: (e: KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (e.target !== e.currentTarget) return;
      trash.current?.classList.toggle("hovered", overTrash(e.evt));
    },
    onDragEnd: (e: KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (e.target !== e.currentTarget) return;
      e.cancelBubble = true;
      const node = e.target;
      const discard = overTrash(e.evt);
      trash.current?.classList.remove("hovered");
      if (o.kind === "arrow" || o.kind === "pen") {
        const path =
          o.kind === "arrow"
            ? [
                [o.u, o.v],
                [o.endU, o.endV],
              ]
            : o.points;
        const origin = boardPoint(0, 0);
        const target = boardPoint(node.x() / 1000, node.y() / 1000);
        node.position({ x: 0, y: 0 });
        if (!discard) {
          const us = path.map(([u]) => u),
            vs = path.map(([, v]) => v);
          const du = clamp(
            target.u - origin.u,
            -Math.min(...us),
            1 - Math.max(...us),
          );
          const dv = clamp(
            target.v - origin.v,
            -Math.min(...vs),
            1 - Math.max(...vs),
          );
          patch(o.id, {
            u: clamp(o.u + du),
            v: clamp(o.v + dv),
            ...(o.kind === "arrow"
              ? { endU: clamp(o.endU + du), endV: clamp(o.endV + dv) }
              : {
                  points: o.points.map(([u, v]) => [
                    clamp(u + du),
                    clamp(v + dv),
                  ]),
                }),
          });
        }
      } else {
        const destination = boardPoint(
          clamp(node.x() / 1000),
          clamp(node.y() / 1000),
        );
        const original = viewPoint(o.u, o.v);
        node.position({ x: original.x * 1000, y: original.y * 1000 });
        if (!discard)
          patch(o.id, {
            ...destination,
            ...(o.kind === "note" ? {} : { surfaceY: null }),
          });
      }
      if (
        discard &&
        s.run([{ type: "remove", id: o.id }]) &&
        s.selected === o.id
      )
        s.set({ selected: null });
    },
  });
  function render(o: Entity) {
    const invalid =
      o.kind === "agent" &&
      agentGround(
        toWorld(o.u, o.v, mapId).x,
        toWorld(o.u, o.v, mapId).z,
        o.surfaceY,
        null,
        mapId,
      ) === null;
    const selected = o.id === s.selected,
      c = invalid ? "#ff6767" : colors[o.team];
    const common = {
      onClick: (e: any) => {
        if (s.tool !== "select") return;
        e.cancelBubble = true;
        s.set({
          selected: o.id,
          ...(o.kind === "agent" || o.kind === "ability"
            ? { agentKey: o.agentKey }
            : {}),
        });
      },
      onTap: () => s.set({ selected: o.id }),
    };
    if (o.kind === "arrow")
      return (
        <Arrow
          key={o.id}
          points={[
            viewPoint(o.u, o.v).x * 1000,
            viewPoint(o.u, o.v).y * 1000,
            viewPoint(o.endU, o.endV).x * 1000,
            viewPoint(o.endU, o.endV).y * 1000,
          ]}
          stroke={c}
          fill={c}
          strokeWidth={selected ? 6 : 4}
          pointerLength={14}
          pointerWidth={12}
          hitStrokeWidth={22}
          {...common}
          {...dragObject(o)}
        />
      );
    if (o.kind === "pen")
      return (
        <Line
          key={o.id}
          points={o.points.flatMap(([u, v]) => {
            const p = viewPoint(u, v);
            return [p.x * 1000, p.y * 1000];
          })}
          stroke={c}
          strokeWidth={selected ? 6 : 4}
          lineCap="round"
          lineJoin="round"
          hitStrokeWidth={20}
          {...common}
          {...dragObject(o)}
        />
      );
    return (
      <Group
        key={o.id}
        x={viewPoint(o.u, o.v).x * 1000}
        y={viewPoint(o.u, o.v).y * 1000}
        scaleX={
          o.kind === "note"
            ? noteScale
            : o.kind === "agent"
              ? Math.max(1, 0.72 / scale)
              : 1
        }
        scaleY={
          o.kind === "note"
            ? noteScale
            : o.kind === "agent"
              ? Math.max(1, 0.72 / scale)
              : 1
        }
        {...dragObject(o)}
        {...common}
        onDblClick={() => {
          if (s.tool !== "select") return;
          if (o.kind === "agent")
            s.set({
              selected: o.id,
              mode: invalid ? "2d" : "3d",
              ...(invalid ? { notice: "此處無法站立，請先移動人物" } : {}),
            });
        }}
      >
        {o.kind === "ability" ? (
          <AbilityGlyph
            object={o}
            selected={selected}
            scale={scale}
            flipped={flipped}
          />
        ) : o.kind === "smoke" ? (
          <>
            <Circle
              radius={mapMeters(o.radius, mapId) * 1000}
              fill={c + "33"}
              stroke={c}
              strokeWidth={selected ? 3 : 1.5}
              dash={[7, 5]}
            />
            <Text text={t("煙")} x={-8} y={-8} fill={c} fontSize={16} />
          </>
        ) : o.kind === "note" ? (
          <>
            <Rect
              width={204}
              height={128}
              fill="#f4d88a"
              cornerRadius={4}
              stroke={selected ? "white" : "#d6ad54"}
              strokeWidth={2}
              shadowColor="#000"
              shadowOpacity={0.32}
              shadowBlur={9}
              shadowOffsetY={3}
            />
            <Rect
              width={204}
              height={9}
              fill="#e9c46a"
              cornerRadius={3}
              listening={false}
            />
            <Text
              text={o.label}
              x={13}
              y={17}
              width={178}
              height={101}
              fill={o.label ? "#302b20" : "#736040"}
              fontFamily="system-ui, Microsoft JhengHei, sans-serif"
              fontSize={17}
              lineHeight={1.28}
              wrap="char"
              ellipsis
              listening={false}
            />
          </>
        ) : (
          <>
            <Group rotation={viewHeading(o.heading, flipped, clockwiseTurns)}>
              {selected && (
                <Circle
                  x={0}
                  y={-47}
                  radius={7}
                  fill="white"
                  draggable
                  onDragMove={(e) => {
                    e.cancelBubble = true;
                    setAim({ id: o.id, heading: pointerHeading(o) });
                  }}
                  onDragEnd={(e) => {
                    e.cancelBubble = true;
                    patch(o.id, { heading: pointerHeading(o) });
                    setAim(null);
                    e.target.position({ x: 0, y: -47 });
                  }}
                />
              )}
            </Group>
            <Circle
              radius={21}
              fill="#141c25"
              stroke={selected ? "#fff" : c}
              strokeWidth={selected ? 3 : 2}
            />
            <Group clipFunc={(ctx) => ctx.arc(0, 0, 17, 0, Math.PI * 2)}>
              <Portrait
                url={
                  agents.find((a) => a.key === o.agentKey)?.icon ||
                  agents[0].icon
                }
              />
            </Group>
            <Circle x={17} y={16} radius={5} fill={c} />
            <Text
              text={invalid ? "⚠ " + o.label : o.label}
              x={-55}
              y={29}
              width={110}
              align="center"
              fill="#fff"
              fontSize={13}
              shadowColor="black"
              shadowBlur={4}
            />
          </>
        )}
      </Group>
    );
  }
  return (
    <div
      className={"board-canvas tool-" + s.tool}
      ref={host}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/tactical-object"))
          e.preventDefault();
      }}
      onDrop={drop}
    >
      <div className="map-tag">
        <span>
          {flipped ? t("進攻方 ↑ · 防守方 ↓") : t("防守方 ↑ · 進攻方 ↓")}
        </span>
      </div>
      <Stage
        ref={stage}
        width={size.width}
        height={size.height}
        onMouseDown={down}
        onMouseMove={move}
        onMouseUp={up}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onWheel={(e) => {
          e.evt.preventDefault();
          setZoom((z) =>
            clamp(z * (e.evt.deltaY < 0 ? 1.1 : 1 / 1.1), 0.65, 3),
          );
        }}
      >
        <Layer x={offset.x} y={offset.y} scaleX={scale} scaleY={scale}>
          <KImage
            name="map"
            x={rotation === 1 || rotation === 2 ? 1000 : 0}
            y={rotation === 2 || rotation === 3 ? 1000 : 0}
            rotation={rotation * 90}
            image={map}
            width={1000}
            height={1000}
            opacity={0.9}
          />
          {showCallouts &&
            scale > 0 &&
            mapCallouts.map((callout) => {
              const { x, y } = viewPoint(callout.u, callout.v);
              const label = callout[language].replace(
                / Side Spawn$/,
                "\nSide Spawn",
              );
              const lines = label.includes("\n") ? 2 : 1;
              const labelOffset = callout.authored
                ? 0
                : (calloutOffsets[callout.en] ?? 0) * (flipped ? -1 : 1);
              return (
                <Text
                  key={callout.en}
                  name="map-callout"
                  text={label}
                  x={x * 1000 - 76 / scale}
                  y={y * 1000 + (labelOffset - 8 * lines) / scale}
                  width={152 / scale}
                  align="center"
                  fontFamily="system-ui, Microsoft JhengHei, sans-serif"
                  fontSize={14 / scale}
                  fontStyle="bold"
                  lineHeight={1.12}
                  fill="#f1f6f8"
                  stroke="#101a23"
                  strokeWidth={3 / scale}
                  fillAfterStrokeEnabled
                  listening={false}
                />
              );
            })}
          {s.board.objects.map(
            (object) =>
              object.kind === "agent" && (
                <AgentVision
                  key={object.id}
                  mapId={mapId}
                  agent={
                    aim?.id === object.id
                      ? { ...object, heading: aim.heading }
                      : object
                  }
                  flipped={flipped}
                  selected={object.id === s.selected}
                />
              ),
          )}
          {castCenter && armedAbility?.castRange && (
            <Circle
              x={castCenter.x * 1000}
              y={castCenter.y * 1000}
              radius={mapMeters(armedAbility.castRange, mapId) * 1000}
              stroke={colors[s.team]}
              fill={colors[s.team] + "14"}
              strokeWidth={1.5 / scale}
              dash={[7 / scale, 6 / scale]}
              listening={false}
            />
          )}
          {s.board.objects.map(render)}
          {drawing && render(drawing)}
        </Layer>
      </Stage>
      <div className="zoom-controls">
        <button
          aria-label={t("縮小地圖")}
          onClick={() => setZoom((z) => Math.max(0.65, z / 1.2))}
        >
          −
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          aria-label={t("放大地圖")}
          onClick={() => setZoom((z) => Math.min(3, z * 1.2))}
        >
          ＋
        </button>
        <button
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          {t("置中")}
        </button>
      </div>
      <div className="canvas-hint">
        {s.tool === "select"
          ? t("右鍵平移 · 雙擊特務開啟 POV · 拖到垃圾桶刪除")
          : s.tool === "arrow" || s.tool === "pen"
            ? t("在地圖上按住拖曳繪製")
            : t("點擊地圖放置物件")}
      </div>
    </div>
  );
}
