// Standard-match charges in v13.10. Entries absent from this table have one
// placeable cast. Additional charges from cooldowns, kills and pickups are not counted.
const multipleCharges: Record<string, Record<string, number>> = {
  Astra: { Star: 5, Ability2: 2 },
  Breach: { Ability1: 2 },
  Brimstone: { Ability2: 3 },
  Clove: { Ability2: 2 },
  Cypher: { Grenade: 2, Ability1: 2 },
  Deadlock: { Ability1: 2 },
  Fade: { Grenade: 2 },
  Jett: { Grenade: 2 },
  "KAY/O": { Ability1: 2 },
  Killjoy: { Grenade: 2 },
  Miks: { Grenade: 2, Heal: 2, Ability2: 2 },
  Omen: { Grenade: 2, Ability2: 2 },
  Phoenix: { Ability2: 2 },
  Raze: { Ability1: 2 },
  Reyna: { Grenade: 2, Ability1: 2, Ability2: 2 },
  Sage: { Ability1: 2 },
  Skye: { Ability2: 2 },
  Sova: { Ability1: 2 },
  Tejo: { Ability2: 2 },
  Veto: { Grenade: 2 },
  Vyse: { Grenade: 2 },
  Yoru: { Ability2: 2 },
};

const sharedCharges: Record<
  string,
  { slots: string[]; max: number; label: string }
> = {
  Astra: {
    slots: ["Star", "Grenade", "Ability1", "Ability2"],
    max: 5,
    label: "星體",
  },
  Miks: { slots: ["Grenade", "Heal"], max: 2, label: "M-Pulse" },
  Reyna: { slots: ["Ability1", "Ability2"], max: 2, label: "吞噬／幽靈" },
};

export function chargeLimit(agentKey: string, slot: string) {
  const group = sharedCharges[agentKey];
  return {
    max: multipleCharges[agentKey]?.[slot] ?? 1,
    shared: group?.slots.includes(slot) ? group : undefined,
  };
}
