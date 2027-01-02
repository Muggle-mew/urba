import { describe, expect, it } from 'vitest';
import { getItemDef } from '@urba/shared';
import { createInitialState, createStageAInitialState, recalcDerived } from '@urba/engine';
import {
  buildComparisonRows,
  buildStatPointPreview,
  buildUnequipComparisonRows,
  equipmentStatBonus,
  factionBonusLines,
  formatChance,
  formatDamageRange,
  formatNumber,
  formatPercentBonus,
  formatPercentagePoints,
  itemEffectLines,
} from './statFormat';

const NOW = 1_700_000_000_000;

/** Стартовое состояние выбранной фракции с фиксированным временем. */
function initial(faction: Parameters<typeof createInitialState>[0]) {
  return createInitialState(faction, 'Проверка', 0, NOW);
}

function derivedOf(faction: Parameters<typeof createInitialState>[0]) {
  const state = initial(faction);
  return { state, derived: recalcDerived(state.character, state.equipment) };
}

describe('statFormat: единый формат чисел и процентов', () => {
  it('форматирует числа, диапазон урона и шансы с одним десятичным знаком', () => {
    expect(formatNumber(11)).toBe('11');
    expect(formatNumber(5.5)).toBe('5.5');
    expect(formatNumber(5.0)).toBe('5');
    expect(formatDamageRange(5.5, 11)).toBe('5.5–11');
    expect(formatDamageRange(6, 12)).toBe('6–12');
    expect(formatDamageRange(2, 4)).toBe('2–4');

    expect(formatChance(0.054)).toBe('5.4%');
    expect(formatChance(0.22)).toBe('22.0%');
    expect(formatChance(0.07)).toBe('7.0%');
    expect(formatChance(0.038)).toBe('3.8%');
    expect(formatChance(0.75)).toBe('75.0%');

    expect(formatPercentBonus(0.1)).toBe('+10%');
    expect(formatPercentBonus(0)).toBe('0%');
    expect(formatPercentBonus(-0.05)).toBe('-5%');
    expect(formatPercentagePoints(0.15)).toBe('+15 п.п.');
    expect(formatPercentagePoints(-0.05)).toBe('-5 п.п.');
  });
});

describe('statFormat: стартовые значения фракций (URBA-15)', () => {
  it('Ковчег: 86 HP, 32 заряда, крит 7.0%, уклонение 5.0%, парирование 3.8%', () => {
    const { derived } = derivedOf('ark');
    expect(derived.maxHp).toBe(86);
    expect(derived.maxSpirit).toBe(32);
    expect(formatDamageRange(derived.minDamage, derived.maxDamage)).toBe('5–10');
    expect(formatChance(derived.critChance)).toBe('7.0%');
    expect(formatChance(derived.dodgeChance)).toBe('5.0%');
    expect(formatChance(derived.parryChance)).toBe('3.8%');
    expect(factionBonusLines('ark', derived)).toEqual(['Бонус фракции: +1 интеллект, +10 здоровья']);
  });

  it('Пепел: урон 5.5–11 и явный бонус +10% к урону', () => {
    const { state, derived } = derivedOf('ash');
    expect(derived.maxHp).toBe(80);
    expect(formatDamageRange(derived.minDamage, derived.maxDamage)).toBe('5.5–11');
    expect(derived.damageMultiplier).toBe(1.1);
    expect(factionBonusLines('ash', derived)).toEqual([
      'Базовый урон 5.5–11 · бонус Пепла +10%',
      'Бонус фракции: +1 сила',
    ]);
    // Множитель фракции — отдельный бонус, а не часть базового диапазона.
    expect(state.character.stats.strength).toBe(6);
  });

  it('Ржавые: крит 7.0% → 22.0% (+15 п.п.)', () => {
    const { derived } = derivedOf('rusted');
    expect(formatChance(derived.critChance)).toBe('22.0%');
    expect(factionBonusLines('rusted', derived)).toEqual([
      'Крит 7.0% → 22.0% (+15 п.п.)',
      'Бонус фракции: +1 ловкость',
    ]);
  });

  it('Анархия: уклонение 5.4% при ловкости 6 (один десятичный знак)', () => {
    const { derived } = derivedOf('anarchy');
    expect(formatChance(derived.dodgeChance)).toBe('5.4%');
    expect(factionBonusLines('anarchy', derived)).toEqual(['Бонус фракции: +1 сила, +1 ловкость']);
  });

  it('Контур: 34 заряда и бонус фракции к запасу', () => {
    const { derived } = derivedOf('circuit');
    expect(derived.maxSpirit).toBe(34);
    expect(factionBonusLines('circuit', derived)).toEqual(['Бонус фракции: +1 интеллект, +2 к запасу заряда']);
  });

  it('база крита для Ржавых считается с зажимом и не уходит в минус', () => {
    const state = initial('rusted');
    const capped = recalcDerived(
      { ...state.character, stats: { ...state.character.stats, intuition: 200 } },
      state.equipment,
    );
    // Крит упирается в максимум 75%; база = 75% − 15 п.п. = 60%, прибавка всё ещё +15 п.п.
    expect(formatChance(capped.critChance)).toBe('75.0%');
    const critLine = factionBonusLines('rusted', capped).find((line) => line.startsWith('Крит '));
    expect(critLine).toBe('Крит 60.0% → 75.0% (+15 п.п.)');
  });
});

describe('statFormat: предпросмотр вложения очка (URBA-06)', () => {
  it('Пепел, сила 6 → 7: здоровье 80 → 84, урон 5.5–11 → 6–12', () => {
    const state = initial('ash');
    const preview = buildStatPointPreview(state.character, state.equipment, 'strength');
    expect(preview.from).toBe(6);
    expect(preview.to).toBe(7);
    expect(preview.changes).toEqual(['здоровье 80 → 84', 'урон 5.5–11 → 6–12', 'парирование 4.1% → 4.4%']);
    expect(preview.summary).toBe('Сила 6 → 7: здоровье 80 → 84, урон 5.5–11 → 6–12, парирование 4.1% → 4.4%');
    // Предпросмотр ничего не тратит и не меняет.
    expect(state.character.freePoints).toBe(3);
    expect(state.character.stats.strength).toBe(6);
  });

  it('ловкость → уклонение, интуиция → крит, интеллект → запас заряда', () => {
    const anarchy = initial('anarchy');
    expect(buildStatPointPreview(anarchy.character, anarchy.equipment, 'dexterity').changes).toEqual([
      'уклонение 5.4% → 5.8%',
    ]);
    const rusted = initial('rusted');
    expect(buildStatPointPreview(rusted.character, rusted.equipment, 'intuition').changes).toEqual([
      'крит 22.0% → 22.4%',
    ]);
    const circuit = initial('circuit');
    expect(buildStatPointPreview(circuit.character, circuit.equipment, 'intelligence').changes).toEqual([
      'запас заряда 34 → 36',
    ]);
  });

  it('кнопка «+» повышает базовую характеристику, а не итог с экипировкой', () => {
    const ark = initial('ark');
    expect(ark.character.stats.strength).toBe(5);
    expect(equipmentStatBonus(ark.character.stats, ark.equipment, 'strength')).toBe(1);
    const preview = buildStatPointPreview(ark.character, ark.equipment, 'strength');
    // +1 к базе (5 → 6), итог с пистолетом становится 7; прежний бонус экипировки не теряется.
    expect(preview.to).toBe(6);
    expect(preview.changes).toContain('здоровье 86 → 90');
  });
});

describe('statFormat: база и экипировка раздельно (URBA-17)', () => {
  it('бонус к силе от пистолета равен +1 и исчезает после снятия оружия', () => {
    const ark = initial('ark');
    expect(equipmentStatBonus(ark.character.stats, ark.equipment, 'strength')).toBe(1);
    expect(equipmentStatBonus(ark.character.stats, ark.equipment, 'intelligence')).toBe(0);

    const withoutWeapon = { ...ark.equipment };
    delete withoutWeapon.weapon;
    expect(equipmentStatBonus(ark.character.stats, withoutWeapon, 'strength')).toBe(0);

    const derived = recalcDerived(ark.character, withoutWeapon);
    expect(derived.maxHp).toBe(82);
    // Без оружия используется урон «с кулаков» (1–2), поэтому диапазон 3.5–7, а не 4.5–9.
    expect(formatDamageRange(derived.minDamage, derived.maxDamage)).toBe('3.5–7');
  });
});

describe('statFormat: сравнение предметов (URBA-12, URBA-17)', () => {
  it('винтовка выжившего (task-28: 4–8 и +2 силы) против пистолета: только изменившиеся показатели', () => {
    const ark = initial('ark');
    const rifle = getItemDef('w_survivor_rifle')!;
    const rows = buildComparisonRows(ark, rifle);
    expect(rows).toEqual([
      { label: 'Урон мин.', cur: '5', next: '7.5', better: 1 },
      { label: 'Урон макс.', cur: '10', next: '15', better: 1 },
      { label: 'Макс. здоровье', cur: '86', next: '90', better: 1 },
      { label: 'Макс. заряд', cur: '32', next: '44', better: 1 },
      { label: 'Парирование', cur: '3.8%', next: '4.1%', better: 1 },
    ]);
    // Крит и уклонение не изменились — строк для них нет.
    expect(rows.some((row) => row.label === 'Крит' || row.label === 'Уклонение')).toBe(false);
  });

  it('обрез: урон, здоровье и парирование растут, проценты показываются с десятыми', () => {
    const ark = initial('ark');
    const rows = buildComparisonRows(ark, getItemDef('w_sawed_shotgun')!);
    expect(rows).toEqual([
      { label: 'Урон мин.', cur: '5', next: '6.5', better: 1 },
      { label: 'Урон макс.', cur: '10', next: '13', better: 1 },
      { label: 'Макс. здоровье', cur: '86', next: '90', better: 1 },
      { label: 'Парирование', cur: '3.8%', next: '4.1%', better: 1 },
    ]);
  });

  it('снайперка у Ржавых: крит 22.0% → 27.0%, уклонение 5.4% → 6.2%; равный макс. урон скрыт', () => {
    const rusted = initial('rusted');
    const rows = buildComparisonRows(rusted, getItemDef('w_shadow_sniper')!);
    expect(rows).toEqual([
      { label: 'Урон мин.', cur: '5', next: '4.5', better: -1 },
      { label: 'Макс. здоровье', cur: '76', next: '72', better: -1 },
      { label: 'Крит', cur: '22.0%', next: '27.0%', better: 1 },
      { label: 'Уклонение', cur: '5.4%', next: '6.2%', better: 1 },
      { label: 'Парирование', cur: '3.8%', next: '3.5%', better: -1 },
    ]);
    // Базовый макс. урон снайперки (5) при силе 5 даёт те же 10, что и пистолет при силе 6.
    expect(rows.some((row) => row.label === 'Урон макс.')).toBe(false);
  });

  it('не показывает строки, где отображаемые значения равны (нет «5% → 5%»)', () => {
    const ark = initial('ark');
    const pistol = getItemDef('w_rusty_pistol')!;
    // Полная копия текущего пистолета: менять нечего.
    expect(buildComparisonRows(ark, { ...pistol, id: 'w_copy', name: 'Копия' })).toEqual([]);
    // Крошечный бонус к криту не меняет отображаемое «7.0%» — строки быть не должно.
    const almostSame = { ...pistol, id: 'w_almost', name: 'Почти копия', bonuses: { strength: 1, critChance: 0.0001 } };
    expect(buildComparisonRows(ark, almostSame)).toEqual([]);
  });

  it('снятие оружия: бонус силы исчезает, здоровье/урон/парирование падают', () => {
    const ark = initial('ark');
    const rows = buildUnequipComparisonRows(ark, 'weapon');
    expect(rows).toEqual([
      { label: 'Урон мин.', cur: '5', next: '3.5', better: -1 },
      { label: 'Урон макс.', cur: '10', next: '7', better: -1 },
      { label: 'Макс. здоровье', cur: '86', next: '82', better: -1 },
      { label: 'Парирование', cur: '3.8%', next: '3.5%', better: -1 },
    ]);
  });

  it('снятие брони убирает броню только из своей зоны', () => {
    const ark = initial('ark');
    expect(buildUnequipComparisonRows(ark, 'chest')).toEqual([
      { label: 'Броня: Грудь', cur: '3', next: '0', better: -1 },
    ]);
    // В пустом слоте снимать нечего.
    expect(buildUnequipComparisonRows(ark, 'head')).toEqual([]);
  });

  it('расходники и квестовые предметы не дают сравнения, но имеют строки эффекта', () => {
    const ark = initial('ark');
    expect(buildComparisonRows(ark, getItemDef('p_small_stim')!)).toEqual([]);
    expect(buildComparisonRows(ark, getItemDef('q_serum')!)).toEqual([]);
    expect(itemEffectLines(getItemDef('p_small_stim')!)).toEqual(['Восстанавливает 30 здоровья']);
    expect(itemEffectLines(getItemDef('p_antirad')!)).toEqual(['+15 ед. заряда']);
    expect(itemEffectLines(getItemDef('p_field_medkit')!)).toEqual(['Восстанавливает 70 здоровья']);
    expect(itemEffectLines(getItemDef('q_serum')!)).toEqual([]);
  });
});

describe('statFormat: новые фракции и нейтрал (#12)', () => {
  type NewFaction = 'ustav' | 'pepel' | 'anarhiya' | 'kontur' | 'oskolki';
  function stageA(faction: NewFaction | null) {
    const state = createStageAInitialState('Проверка', 0, NOW);
    const withFaction = { ...state, character: { ...state.character, faction, hasSworn: faction !== null } };
    return { state: withFaction, derived: recalcDerived(withFaction.character, withFaction.equipment) };
  }

  it('у нейтрала нет фракционных строк и бонуса', () => {
    const { derived } = stageA(null);
    expect(factionBonusLines(null, derived)).toEqual([]);
    expect(factionBonusLines(undefined, derived)).toEqual([]);
    expect(derived.maxHp).toBe(76);
    expect(derived.maxSpirit).toBe(30);
  });

  it('Устав: +1 сила и +10 здоровья — одна строка с итогом', () => {
    const { derived } = stageA('ustav');
    expect(derived.maxHp).toBe(90);
    expect(factionBonusLines('ustav', derived)).toEqual(['Бонус фракции: +1 сила, +10 здоровья']);
  });

  it('Пепел: крит 7.0% → 22.0% (+15 п.п.) и +1 ловкость', () => {
    const { derived } = stageA('pepel');
    expect(formatChance(derived.critChance)).toBe('22.0%');
    expect(factionBonusLines('pepel', derived)).toEqual([
      'Крит 7.0% → 22.0% (+15 п.п.)',
      'Бонус фракции: +1 ловкость',
    ]);
  });

  it('Анархия: +1 сила и +1 ловкость', () => {
    const { derived } = stageA('anarhiya');
    expect(factionBonusLines('anarhiya', derived)).toEqual(['Бонус фракции: +1 сила, +1 ловкость']);
  });

  it('Контур: +1 интеллект и +2 к запасу заряда', () => {
    const { derived } = stageA('kontur');
    expect(derived.maxSpirit).toBe(34);
    expect(factionBonusLines('kontur', derived)).toEqual(['Бонус фракции: +1 интеллект, +2 к запасу заряда']);
  });

  it('Осколки: ×1.1 урона и +1 интеллект', () => {
    const { derived } = stageA('oskolki');
    expect(derived.damageMultiplier).toBe(1.1);
    expect(factionBonusLines('oskolki', derived)).toEqual([
      'Базовый урон 5–10 · бонус Осколков +10%',
      'Бонус фракции: +1 интеллект',
    ]);
  });
});
