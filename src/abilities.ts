import agents from "./agents.json";
import { abilityRange } from "./ability-ranges";
import { visualProfiles, type VisualProfile } from "./ability-visuals";
export type AbilityShape =
  "smoke" | "area" | "wall" | "device" | "projectile" | "marker";
export const slotKeys: Record<string, string> = {
  Grenade: "C",
  Ability1: "Q",
  Ability2: "E",
  Ultimate: "X",
  Star: "F",
  Heal: "V",
};
// Keep hidden definitions readable for saved plans.
export function abilityDefinition(agentKey: string, slot: string) {
  const a = agents.find((a) => a.key === agentKey),
    b = a?.abilities.find((b) => b.slot === slot);
  if (!a || !b) return undefined;
  const visual: VisualProfile = visualProfiles[`${agentKey}:${slot}`] ?? {
    style: "icon",
    shape: "marker",
    color: "#b7cbd9",
    radius: 0.65,
  };
  const range = abilityRange(agentKey, slot);
  return {
    ...b,
    agentKey: a.key,
    agentName: a.name,
    key: slotKeys[slot],
    ...visual,
    ...range,
    length: range.maxLength ?? visual.length ?? 8,
    width: visual.width ?? 1,
    available:
      !!visualProfiles[`${agentKey}:${slot}`] &&
      !(agentKey === "Harbor" && slot === "Ability1"),
  };
}
export const shapeNames: Record<AbilityShape, string> = {
  smoke: "煙幕",
  area: "範圍技能",
  wall: "方向技能",
  device: "裝置",
  projectile: "投射物",
  marker: "技能標記",
};
export type UtilityCategory =
  "投擲" | "牆壁" | "煙霧" | "陷阱" | "標記" | "範圍";
export function utilityCategory(
  agentKey: string,
  slot: string,
): UtilityCategory | undefined {
  const d = abilityDefinition(agentKey, slot);
  if (!d?.available) return undefined;
  return (
    {
      smoke: "煙霧",
      area: "範圍",
      wall: "牆壁",
      device: "陷阱",
      projectile: "投擲",
      marker: "標記",
    } as const
  )[d.shape];
}
export function tacticalAbilities(agentKey: string) {
  return (agents.find((a) => a.key === agentKey)?.abilities ?? []).filter(
    (a) => abilityDefinition(agentKey, a.slot)?.available,
  );
}
