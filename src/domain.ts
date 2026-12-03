import { z } from "zod";
import { abilityDefinition } from "./abilities";
import { chargeLimit } from "./ability-charges";
import agents from "./agents.json";
import { agentGround } from "./placement";
import { ASCENT, mapDefinition, hasMap } from "./maps";
export { MAPS } from "./maps";
export const MAP_REVISION = ASCENT.revision;
export const WORLD = {
  xMultiplier: ASCENT.xMultiplier,
  zMultiplier: ASCENT.zMultiplier,
  xOffset: ASCENT.xOffset,
  zOffset: ASCENT.zOffset,
};
// API minimap u corresponds to game Y (= world Z); v corresponds to game X.
export function toWorld(u: number, v: number, mapId?: string) {
  const map = mapDefinition(mapId);
  return {
    x: (v - map.zOffset) / map.zMultiplier,
    z: (u - map.xOffset) / map.xMultiplier,
  };
}
export function toMap(x: number, z: number, mapId?: string) {
  const map = mapDefinition(mapId);
  return {
    u: z * map.xMultiplier + map.xOffset,
    v: x * map.zMultiplier + map.zOffset,
  };
}
export const normalizeHeading = (h: number) => ((h % 360) + 360) % 360;
export const headingToYaw = (h: number) => -Math.PI / 2 - (h * Math.PI) / 180;
export const yawToHeading = (y: number) =>
  normalizeHeading(((-y - Math.PI / 2) * 180) / Math.PI);
export const clamp = (n: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, n));
export const mapMeters = (meters: number, mapId?: string) =>
  meters * mapDefinition(mapId).xMultiplier;
const uv = z.number().finite().min(0).max(1);
const base = {
  id: z.string().min(1).max(80),
  u: uv,
  v: uv,
  label: z.string().max(180),
  team: z.enum(["attack", "defense"]),
};
export const EntitySchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...base,
      kind: z.literal("ability"),
      agentKey: z.string().max(80),
      slot: z.enum([
        "Grenade",
        "Ability1",
        "Ability2",
        "Ultimate",
        "Star",
        "Heal",
      ]),
      ownerId: z.string().max(80).nullable(),
      heading: z.number().finite().min(0).max(360),
      radius: z.number().finite().min(0.05).max(30),
      length: z.number().finite().min(0.1).max(80),
      width: z.number().finite().min(0.05).max(30),
      surfaceY: z.number().finite().min(-10).max(80).nullable(),
    })
    .strict()
    .refine(
      (o) => !!abilityDefinition(o.agentKey, o.slot),
      "找不到此特務的技能",
    ),
  z
    .object({
      ...base,
      kind: z.literal("agent"),
      agentKey: z.string().max(80),
      heading: z.number().finite().min(0).max(360),
      surfaceY: z.number().finite().min(-10).max(80).nullable(),
      eyeHeight: z.number().min(0.5).max(2.5),
    })
    .strict()
    .refine((o) => agents.some((a) => a.key === o.agentKey), "找不到此特務"),
  z
    .object({
      ...base,
      kind: z.literal("smoke"),
      radius: z.number().finite().min(0.5).max(12),
      surfaceY: z.number().finite().min(-10).max(80).nullable(),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("arrow"), endU: uv, endV: uv }).strict(),
  z.object({ ...base, kind: z.literal("note") }).strict(),
  z
    .object({
      ...base,
      kind: z.literal("pen"),
      points: z
        .array(z.tuple([uv, uv]))
        .min(2)
        .max(600),
    })
    .strict(),
]);
export type Entity = z.infer<typeof EntitySchema>;
export type Agent = Extract<Entity, { kind: "agent" }>;
export type Ability = Extract<Entity, { kind: "ability" }>;
export function makeAbility(
  agentKey: string,
  slot: Ability["slot"],
  u: number,
  v: number,
  team: Team,
  ownerId: string | null = null,
): Ability {
  const d = abilityDefinition(agentKey, slot);
  if (!d) throw Error("找不到角色技能");
  return {
    id: crypto.randomUUID(),
    kind: "ability",
    agentKey,
    slot,
    u,
    v,
    team,
    label: d.name,
    ownerId,
    heading: 0,
    radius: d.radius,
    length: d.length,
    width: d.width,
    surfaceY: null,
  };
}
export type Team = Entity["team"];
export const TEAM_LIMIT = 5;
export function teamSize(objects: Entity[], team: Team) {
  return objects.filter(
    (object) => object.kind === "agent" && object.team === team,
  ).length;
}
export function findTeamAgent(
  objects: Entity[],
  agentKey: string,
  team: Team,
): Agent | undefined {
  return objects.find(
    (object): object is Agent =>
      object.kind === "agent" &&
      object.agentKey === agentKey &&
      object.team === team,
  );
}
export function abilityStock(
  objects: Entity[],
  agentKey: string,
  slot: string,
  team: Team,
  omitId?: string,
) {
  const { max, shared } = chargeLimit(agentKey, slot);
  let used = 0,
    sharedUsed = 0;
  for (const object of objects) {
    if (
      object.kind !== "ability" ||
      object.id === omitId ||
      object.agentKey !== agentKey ||
      object.team !== team
    )
      continue;
    if (object.slot === slot) used++;
    if (shared?.slots.includes(object.slot)) sharedUsed++;
  }
  return {
    max,
    used,
    remaining: Math.max(
      0,
      Math.min(max - used, shared ? shared.max - sharedUsed : max),
    ),
    shared: shared && {
      label: shared.label,
      max: shared.max,
      used: sharedUsed,
    },
  };
}

function checkAbilityStock(objects: Entity[], object: Ability, old?: Entity) {
  const sameAgent =
    old?.kind === "ability" &&
    old.agentKey === object.agentKey &&
    old.team === object.team;
  if (sameAgent && old.slot === object.slot) return;
  const stock = abilityStock(
    objects,
    object.agentKey,
    object.slot,
    object.team,
    old?.id,
  );
  const { shared } = chargeLimit(object.agentKey, object.slot);
  const samePool = sameAgent && shared?.slots.includes(old.slot);
  if (
    stock.used >= stock.max ||
    (!samePool && stock.shared && stock.shared.used >= stock.shared.max)
  ) {
    const skill = abilityDefinition(object.agentKey, object.slot);
    throw Error(`技能數量已達上限：${skill?.name ?? object.slot}`);
  }
}

export function abilityCaster(
  objects: Entity[],
  agentKey: string,
  team: Team,
  ownerId?: string | null,
): Agent | undefined {
  const owner = objects.find(
    (object): object is Agent =>
      object.kind === "agent" &&
      object.id === ownerId &&
      object.team === team &&
      object.agentKey === agentKey,
  );
  return owner ?? findTeamAgent(objects, agentKey, team);
}

function horizontalDistance(
  a: { u: number; v: number },
  b: { u: number; v: number },
  mapId: string,
) {
  const start = toWorld(a.u, a.v, mapId),
    end = toWorld(b.u, b.v, mapId);
  return Math.hypot(end.x - start.x, end.z - start.z);
}

function checkAbilityRange(
  objects: Entity[],
  object: Ability,
  previous: Entity | undefined,
  mapId: string,
) {
  const d = abilityDefinition(object.agentKey, object.slot)!;
  const old =
    previous?.kind === "ability" &&
    previous.agentKey === object.agentKey &&
    previous.slot === object.slot
      ? previous
      : undefined;
  if (
    object.length !== old?.length &&
    (object.length < (d.minLength ?? 0.1) ||
      object.length > (d.maxLength ?? 80))
  )
    throw Error(
      `技能長度須介於 ${d.minLength ?? 0.1} 至 ${d.maxLength} 公尺：${d.name}`,
    );
  if (!d.castRange) return;
  const caster = abilityCaster(
    objects,
    object.agentKey,
    object.team,
    object.ownerId,
  );
  if (!caster) return;
  const distance = horizontalDistance(caster, object, mapId);
  const oldCaster =
    old && abilityCaster(objects, old.agentKey, old.team, old.ownerId);
  if (
    distance > d.castRange + 1e-6 &&
    (oldCaster?.id !== caster.id ||
      !old ||
      distance > horizontalDistance(caster, old, mapId) + 1e-6)
  )
    throw Error(`超出施放距離：${d.name}最多 ${d.castRange} 公尺`);
}
export type Tool = "select" | "agent" | "ability" | "smoke" | "arrow" | "pen";
export const BoardSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().max(80),
    name: z.string().min(1).max(80),
    mapId: z.custom<string>(hasMap),
    mapRevision: z.string(),
    objects: z.array(EntitySchema).max(300),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.mapRevision !== mapDefinition(b.mapId).revision)
      ctx.addIssue({
        code: "custom",
        path: ["mapRevision"],
        message: "地圖版本不符",
      });
    if (new Set(b.objects.map((o) => o.id)).size !== b.objects.length)
      ctx.addIssue({ code: "custom", message: "物件 ID 不可重複" });
  });
export type Board = z.infer<typeof BoardSchema>;
export type Command =
  | { type: "add"; object: Entity }
  | { type: "patch"; id: string; fields: Record<string, unknown> }
  | { type: "remove"; id: string }
  | { type: "clear" }
  | { type: "rename"; name: string };
export const CommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), object: EntitySchema }).strict(),
  z
    .object({
      type: z.literal("patch"),
      id: z.string().max(80),
      fields: z.record(z.string(), z.unknown()),
    })
    .strict(),
  z.object({ type: z.literal("remove"), id: z.string().max(80) }).strict(),
  z.object({ type: z.literal("clear") }).strict(),
  z
    .object({ type: z.literal("rename"), name: z.string().min(1).max(80) })
    .strict(),
]);
export function applyCommands(
  board: Board,
  commands: Command[],
  replay = false,
): Board {
  const result = structuredClone(board);
  for (const c of commands) {
    if (c.type === "clear") {
      result.objects = [];
      continue;
    }
    if (c.type === "rename") {
      result.name = c.name;
      continue;
    }
    if (c.type === "add") {
      if (result.objects.some((o) => o.id === c.object.id))
        throw Error("物件已存在");
      const object = EntitySchema.parse(c.object);
      if (!replay && object.kind === "ability") {
        checkAbilityStock(result.objects, object);
        checkAbilityRange(result.objects, object, undefined, board.mapId);
      }
      if (object.kind === "agent" && !replay) {
        if (teamSize(result.objects, object.team) >= TEAM_LIMIT)
          throw Error("每一方最多只能放置 5 位特務");
        if (findTeamAgent(result.objects, object.agentKey, object.team))
          throw Error("同一方不能重複配置相同特務");
        const { x, z } = toWorld(object.u, object.v, board.mapId),
          ground = agentGround(x, z, object.surfaceY, null, board.mapId);
        if (ground === null) throw Error("這裡無法站立，請避開牆體與障礙物");
        object.surfaceY = ground;
      }
      result.objects.push(object);
      continue;
    }
    const i = result.objects.findIndex((o) => o.id === c.id);
    if (i < 0) throw Error("物件已被刪除");
    if (c.type === "remove") {
      result.objects.splice(i, 1);
      continue;
    }
    if ("id" in c.fields || "kind" in c.fields) throw Error("不能修改物件識別");
    const object = EntitySchema.parse({ ...result.objects[i], ...c.fields });
    if (!replay && object.kind === "ability") {
      checkAbilityStock(result.objects, object, result.objects[i]);
      checkAbilityRange(result.objects, object, result.objects[i], board.mapId);
    }
    if (
      !replay &&
      object.kind === "agent" &&
      object.team !== result.objects[i].team &&
      teamSize(result.objects, object.team) >= TEAM_LIMIT
    )
      throw Error("每一方最多只能放置 5 位特務");
    const previous = result.objects[i];
    if (
      !replay &&
      object.kind === "agent" &&
      previous.kind === "agent" &&
      (object.team !== previous.team ||
        object.agentKey !== previous.agentKey) &&
      findTeamAgent(result.objects, object.agentKey, object.team)
    )
      throw Error("同一方不能重複配置相同特務");
    if (
      !replay &&
      object.kind === "agent" &&
      ["u", "v", "surfaceY"].some((k) => k in c.fields)
    ) {
      const { x, z } = toWorld(object.u, object.v, board.mapId);
      const moved = object.u !== previous.u || object.v !== previous.v;
      const ground = agentGround(
        x,
        z,
        "surfaceY" in c.fields ? object.surfaceY : null,
        moved && previous.kind === "agent" ? previous.surfaceY : null,
        board.mapId,
      );
      if (ground === null) throw Error("這裡無法站立，已保留原本位置");
      object.surfaceY = ground;
    }
    result.objects[i] = object;
  }
  return BoardSchema.parse(result);
}
export function inverseCommands(
  board: Board,
  commands: Command[],
  replay = false,
): Command[] {
  let b = board;
  const inverse: Command[] = [];
  for (const c of commands) {
    if (c.type === "add") inverse.unshift({ type: "remove", id: c.object.id });
    if (c.type === "rename") inverse.unshift({ type: "rename", name: b.name });
    if (c.type === "clear")
      inverse.unshift(
        ...b.objects.map((object) => ({ type: "add" as const, object })),
      );
    if (c.type === "remove")
      inverse.unshift({
        type: "add",
        object: structuredClone(b.objects.find((o) => o.id === c.id)!),
      });
    if (c.type === "patch") {
      const old = b.objects.find((o) => o.id === c.id)!;
      inverse.unshift({
        type: "patch",
        id: c.id,
        fields: Object.fromEntries(
          Object.keys(c.fields).map((k) => [k, (old as any)[k]]),
        ),
      });
    }
    b = applyCommands(b, [c], replay);
  }
  return inverse;
}
export function createBlankBoard(mapId: Board["mapId"] = ASCENT.id): Board {
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    name: "未命名戰術",
    mapId,
    mapRevision: mapDefinition(mapId).revision,
    objects: [],
  };
}

export function createDemo(): Board {
  const at = (x: number, z: number) => toMap(x, z);
  return {
    ...createBlankBoard(),
    name: "A 點夾攻 · 第一套戰術",
    objects: [
      {
        id: crypto.randomUUID(),
        kind: "agent",
        agentKey: "Omen",
        ...at(60.5, -55.5),
        label: "Omen",
        team: "attack",
        heading: 270,
        surfaceY: 4,
        eyeHeight: 1.75,
      },
      {
        id: crypto.randomUUID(),
        kind: "agent",
        agentKey: "Sova",
        ...at(57, -64),
        label: "Sova",
        team: "attack",
        heading: 270,
        surfaceY: 4,
        eyeHeight: 1.75,
      },
      {
        id: crypto.randomUUID(),
        kind: "agent",
        agentKey: "Jett",
        ...at(59, -49.3),
        label: "Jett",
        team: "attack",
        heading: 270,
        surfaceY: 4,
        eyeHeight: 1.75,
      },
      {
        ...makeAbility(
          "Omen",
          "Ability2",
          at(58, -76).u,
          at(58, -76).v,
          "attack",
        ),
        label: "黑影籠罩 · 天堂",
        surfaceY: 5,
      },
      {
        ...makeAbility(
          "Omen",
          "Ability2",
          at(44.5, -63).u,
          at(44.5, -63).v,
          "attack",
        ),
        label: "黑影籠罩 · 樹屋",
        surfaceY: 4,
      },
      {
        id: crypto.randomUUID(),
        kind: "arrow",
        ...at(60, -49),
        label: "同步進場",
        team: "attack",
        endU: at(60, -62).u,
        endV: at(60, -62).v,
      },
    ],
  };
}
