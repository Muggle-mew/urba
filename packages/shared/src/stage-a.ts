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

// Прямые бонусы суммируются с производными от характеристик.
// Вероятности в долях единицы, множитель применяется при расчёте удара.
export interface FactionBonus {
  readonly statBonus: Readonly<Partial<Record<'strength' | 'dexterity' | 'intelligence', number>>>;
  readonly hpBonus: number;
  readonly spiritBonus: number;
  readonly critBonus: number;
  readonly damageMultiplier: number;
}

export const NEUTRAL_BONUS: FactionBonus = {
  statBonus: {}, hpBonus: 0, spiritBonus: 0, critBonus: 0, damageMultiplier: 1,
};

export const STAGE_A_FACTIONS: Readonly<Record<FactionId, FactionBonus & { readonly name: string }>> = {
  ustav: { ...NEUTRAL_BONUS, name: 'Устав', statBonus: { strength: 1 }, hpBonus: 10 },
  pepel: { ...NEUTRAL_BONUS, name: 'Пепел', statBonus: { dexterity: 1 }, critBonus: 0.15 },
  anarhiya: { ...NEUTRAL_BONUS, name: 'Анархия', statBonus: { strength: 1, dexterity: 1 } },
  kontur: { ...NEUTRAL_BONUS, name: 'Контур', statBonus: { intelligence: 1 }, spiritBonus: 2 },
  oskolki: { ...NEUTRAL_BONUS, name: 'Осколки', statBonus: { intelligence: 1 }, damageMultiplier: 1.1 },
};
