import releaseMaps from "./released-maps.json";

export type MapDefinition = {
  id: string;
  label: string;
  english?: string;
  revision: string;
  clockwiseTurns: number;
  xMultiplier: number;
  zMultiplier: number;
  xOffset: number;
  zOffset: number;
  callouts?: { en: string; "zh-TW": string; x: number; y: number; z: number }[];
};

export const ASCENT: MapDefinition = {
  id: "ascent",
  label: "義境空島",
  english: "Ascent",
  revision: "ascent-local-20261022-alpha193",
  clockwiseTurns: 1,
  xMultiplier: 0.007,
  zMultiplier: -0.007,
  xOffset: 0.813895,
  zOffset: 0.573242,
};
export const MAPS: readonly MapDefinition[] = [ASCENT, ...releaseMaps];
const maps = new Map(MAPS.map((map) => [map.id, map]));
export function hasMap(id: unknown): id is string {
  return typeof id === "string" && maps.has(id);
}
export function mapDefinition(id = ASCENT.id): MapDefinition {
  const map = maps.get(id);
  if (!map) throw new Error(`Unknown map: ${id}`);
  return map;
}
