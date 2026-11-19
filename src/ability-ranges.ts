// Values are in meters. Cast range is from the caster to the targeting anchor.
// Length is along the effect, rather than the distance to its placement.
// Sources for each value are listed in the README.
type AbilityRange = {
  castRange?: number;
  minLength?: number;
  maxLength?: number;
};

const ranges: Record<string, AbilityRange> = {
  "Breach:Ability2": { minLength: 8, maxLength: 56 },
  "Breach:Ultimate": { maxLength: 32 },
  "Brimstone:Ability2": { castRange: 55 },
  "Brimstone:Ultimate": { castRange: 60 },
  "Chamber:Grenade": { castRange: 12 },
  "Clove:Ability2": { castRange: 60 },
  "Cypher:Grenade": { castRange: 20, maxLength: 15 },
  "Cypher:Ability2": { castRange: 20 },
  "Fade:Ultimate": { maxLength: 40 },
  "Harbor:Ability1": { maxLength: 60 },
  "Harbor:Ability2": { castRange: 80 },
  "Harbor:Ultimate": { maxLength: 34 },
  "Iso:Grenade": { maxLength: 27.5 },
  "Iso:Ability1": { maxLength: 34.875 },
  "Killjoy:Ability1": { castRange: 10 },
  "Killjoy:Ability2": { castRange: 4.5 },
  "Miks:Ability2": { castRange: 55.5 },
  "Miks:Ultimate": { maxLength: 40 },
  "Neon:Grenade": { maxLength: 45 },
  "Omen:Grenade": { castRange: 15 },
  "Omen:Ability1": { maxLength: 25 },
  "Omen:Ability2": { castRange: 80 },
  "Phoenix:Grenade": { minLength: 1, maxLength: 21 },
  "Sage:Grenade": { castRange: 15, maxLength: 10.4 },
  "Sova:Ultimate": { maxLength: 66 },
  "Tejo:Ability2": { castRange: 45 },
  "Veto:Grenade": { castRange: 20 },
  "Viper:Ability2": { maxLength: 60 },
};

export function abilityRange(agentKey: string, slot: string): AbilityRange {
  return ranges[`${agentKey}:${slot}`] ?? {};
}
