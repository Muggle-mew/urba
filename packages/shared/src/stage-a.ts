// Этап A (#12). Отдельное пространство ID до переключения формата героя.
export type FactionId = 'ustav' | 'pepel' | 'anarhiya' | 'kontur' | 'oskolki';

export interface FactionRepNPC {
  factionId: FactionId;
  locationId: string;
  npcId: string;
}

export interface AbilityUnlock {
  level: number;
  abilityId: string;
}

export interface FactionSpell {
  id: string;
  factionId: FactionId;
  name: string;
  description: string;
}

export const ABILITY_UNLOCKS: readonly AbilityUnlock[] = [];
export const OATH_RULES = { minLevel: 11, exitCost: 500, reentryCost: 500 } as const;

export const FACTION_REPS: readonly FactionRepNPC[] = [
  { factionId: 'ustav', locationId: 'loc_shelter12', npcId: 'npc_rep_ustav' },
  { factionId: 'pepel', locationId: 'loc_salt', npcId: 'npc_rep_pepel' },
  { factionId: 'anarhiya', locationId: 'loc_salt_tract', npcId: 'npc_rep_anarhiya' },
  { factionId: 'kontur', locationId: 'loc_kuznya', npcId: 'npc_rep_kontur' },
  { factionId: 'oskolki', locationId: 'loc_old_city_ruins', npcId: 'npc_rep_oskolki' },
];
