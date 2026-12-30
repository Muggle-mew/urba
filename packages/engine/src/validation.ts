// Валидация сохранения (validateSave) и миграция старых форматов.
import {
  LOCATION_BY_ID,
  SAVE_KEY,
  SAVE_VERSION,
  STAGE_A_SAVE_VERSION,
  isStageAFaction,
} from '@urba/shared';
import type { DungeonState, Faction, GameState, TravelState } from '@urba/shared';

export { SAVE_KEY, SAVE_VERSION };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Проверка минимально необходимой структуры сохранения. */
export function validateSave(raw: unknown): raw is GameState {
  if (!isRecord(raw)) return false;
  if (!isRecord(raw.character)) return false;
  const ch = raw.character;
  if (typeof ch.name !== 'string' || typeof ch.level !== 'number' || !isRecord(ch.stats)) return false;
  if (!Array.isArray(raw.inventory)) return false;
  if (!isRecord(raw.equipment)) return false;
  if (typeof raw.locationId !== 'string' || typeof raw.gold !== 'number') return false;
  if (typeof raw.version !== 'number' || typeof raw.savedAt !== 'number') return false;
  return true;
}

/** Исторический алиас validateSave. */
export const validateState = validateSave;

/**
 * Проверка сохранения нового профиля #12 (v3). Старые v1/v2 сюда не подходят:
 * перенос старых героев не выполняется. Старый ключ читает прежняя версия.
 */
export function validateStageASave(raw: unknown): raw is GameState {
  if (!validateSave(raw)) return false;
  if (raw.version !== STAGE_A_SAVE_VERSION) return false;
  const ch = raw.character;
  if (!(ch.faction === null || isStageAFaction(ch.faction))) return false;
  if (typeof ch.hasSworn !== 'boolean') return false;
  return true;
}

// ---------- Миграция v1 (прототип, старый сеттинг) → v2 ----------

const OLD_FACTIONS: Record<string, Faction> = { light: 'ark', dark: 'ash', chaos: 'rusted' };
const OLD_LOCATIONS: Record<string, string> = {
  loc_haven: 'loc_shelter12',
  loc_forest: 'loc_dead_forest',
  loc_ruins: 'loc_old_city_ruins',
};
const OLD_ITEMS: Record<string, string> = {
  w_rusty_sword: 'w_rusty_pistol',
  w_iron_axe: 'w_sawed_shotgun',
  w_iron_axe_plus: 'w_sawed_shotgun_plus',
  w_hunting_spear: 'w_patrol_revolver',
  w_bone_club: 'w_heavy_crossbow',
  w_shadow_dagger: 'w_shadow_sniper',
  w_apprentice_staff: 'w_survivor_rifle',
  w_steel_sword: 'w_assault_rifle',
  w_steel_sword_plus: 'w_assault_rifle_plus',
  w_warden_glaive: 'w_psionic_mg',
  h_leather_cap: 'h_dust_helmet',
  h_iron_helm: 'h_army_helmet',
  h_iron_helm_plus: 'h_army_helmet_plus',
  c_padded_jacket: 'c_padded_vest',
  c_chain_mail: 'c_chain_vest',
  b_leather_belt: 'b_scrap_belt',
  b_iron_belt: 'b_heavy_belt',
  l_cloth_pants: 'l_knee_pads',
  l_iron_greaves: 'l_combat_greaves',
  s_wooden_shield: 's_scrap_shield',
  s_wooden_shield_plus: 's_scrap_shield_plus',
  p_small_heal: 'p_small_stim',
  p_greater_heal: 'p_field_medkit',
  p_spirit_tonic: 'p_antirad',
  q_silver_herb: 'q_serum',
  q_guard_seal: 'q_drone_chip',
};
const OLD_QUESTS: Record<string, string> = {
  qst_brigands: 'qst_raiders',
  qst_silver_herb: 'qst_serum',
  qst_visit_healer: 'qst_visit_medic',
};

function mapLocationId(id: unknown): string {
  if (typeof id !== 'string') return 'loc_shelter12';
  const mapped = OLD_LOCATIONS[id] ?? id;
  return LOCATION_BY_ID[mapped] ? mapped : 'loc_shelter12';
}

function mapItem(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const id = typeof raw.id === 'string' ? OLD_ITEMS[raw.id] ?? raw.id : raw.id;
  return { ...raw, id };
}

function mapDungeon(raw: unknown): DungeonState | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.seed !== 'number' || typeof raw.floor !== 'number' || typeof raw.roomIndex !== 'number') return null;
  if (!Array.isArray(raw.resolved)) return null;
  const dungeonId = typeof raw.dungeonId === 'string' ? raw.dungeonId : 'dungeon_bunker';
  return {
    dungeonId,
    seed: raw.seed,
    floor: raw.floor,
    roomIndex: raw.roomIndex,
    resolved: raw.resolved.filter((r): r is string => typeof r === 'string'),
  };
}

/** Миграция старых форматов. v1 (прототип) конвертируется в v2; прочие версии отклоняются. */
export function migrate(raw: unknown): GameState | null {
  if (!isRecord(raw)) return null;
  if (raw.version === 1) {
    const legacy = raw as Record<string, unknown>;
    if (!isRecord(legacy.character)) return null;
    const ch = legacy.character as Record<string, unknown>;
    const faction = typeof ch.faction === 'string' ? OLD_FACTIONS[ch.faction] ?? ch.faction : 'ark';
    const equipmentRaw = isRecord(legacy.equipment) ? legacy.equipment : {};
    const equipment: Record<string, unknown> = {};
    for (const [slot, item] of Object.entries(equipmentRaw)) equipment[slot] = mapItem(item);
    const inventory = Array.isArray(legacy.inventory) ? legacy.inventory.map(mapItem) : [];
    const quests = Array.isArray(legacy.quests)
      ? legacy.quests
          .filter(isRecord)
          .map((q) => ({ ...q, id: typeof q.id === 'string' ? OLD_QUESTS[q.id] ?? q.id : q.id }))
      : [];
    let travel: TravelState | null = null;
    if (isRecord(legacy.travel)) {
      const t = legacy.travel;
      if (typeof t.startedAt === 'number' && typeof t.endsAt === 'number') {
        travel = {
          fromId: mapLocationId(t.fromId),
          toId: mapLocationId(t.toId),
          startedAt: t.startedAt,
          endsAt: t.endsAt,
        };
      }
    }
    const migrated: GameState = {
      ...(legacy as unknown as GameState),
      version: SAVE_VERSION,
      character: { ...(ch as unknown as GameState['character']), faction },
      equipment: equipment as GameState['equipment'],
      inventory: inventory as GameState['inventory'],
      quests: quests as GameState['quests'],
      locationId: mapLocationId(legacy.locationId),
      travel,
      dungeon: mapDungeon(legacy.dungeon),
      battle: null,
      battleSource: 'location',
    };
    return validateSave(migrated) ? migrated : null;
  }
  if (raw.version !== SAVE_VERSION) return null;
  if (!validateSave(raw)) return null;
  return raw;
}
