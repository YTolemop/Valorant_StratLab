import { ASCENT, mapDefinition } from "./maps";
import { getPlacement, registerPlacement } from "./placement";
import { registerVision } from "./vision";

const pending = new Map<string, Promise<void>>();

export function loadMapData(mapId: string): Promise<void> | undefined {
  if (mapId === ASCENT.id || getPlacement(mapId)) return;
  let loading = pending.get(mapId);
  if (loading) return loading;
  const map = mapDefinition(mapId);
  const get = async (name: string) => {
    const response = await fetch(
      `/maps/${map.id}/${name}.json?v=${map.revision}`,
    );
    if (!response.ok) throw new Error(`Unable to load map ${map.id}: ${name}`);
    return response.json();
  };
  loading = Promise.all([get("placement"), get("vision")])
    .then(([grid, vision]) => {
      registerVision(mapId, vision);
      registerPlacement(mapId, grid);
    })
    .finally(() => pending.delete(mapId));
  pending.set(mapId, loading);
  return loading;
}
