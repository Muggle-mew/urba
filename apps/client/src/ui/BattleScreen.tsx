import { useEffect, useRef, useState } from 'react';
import {
  ABILITIES,
  ABILITY_BY_ID,
  ALL_ZONES,
  BALANCE,
  COMBO_BY_ID,
  COMBOS,
  ENEMY_BY_ID,
  NON_STRIKE_ABILITY_IDS,
  PLAYER_SPRITE,
  WORLD21_ENEMY_BY_ID,
  ZONE_NAMES,
} from '@urba/shared';
import type { AttackZone, BattleState, GameState, PlayerAction } from '@urba/shared';
import { isValidZoneSelection, recalcDerived, suggestPlayerZones, summarizeLastTurn, toggleZone } from '@urba/engine';
import type { BattleSummary } from './App';

interface Props {
  battle: BattleState;
  game: GameState;
  summary: BattleSummary | null;
  onTurn: (action: PlayerAction) => void;
  onClose: () => void;
  onUseItem: (uid: string) => void;
  /** #21: сохранить выбранные зоны в текущем бою (чтобы F5 не сбрасывал их). */
  onZoneChange?: (attackZones: AttackZone[], defenseZones: AttackZone[], auto?: boolean) => void;
  /** #21: скрыть обучающую подсказку до конца текущего боя и не показывать после F5. */
  onDismissTutorial?: () => void;
  /**
   * Решение автора (02.01.2027): поражение в подземелье не выбрасывает героя в Убежище —
   * он остаётся в том же походе и может повторить бой. Меняет текст поражения и кнопку возврата.
   */
  defeatInDungeon?: boolean;
}

const NON_STRIKE = new Set(NON_STRIKE_ABILITY_IDS);
type MobileTab = 'zones' | 'abilities' | 'journal';

/**
 * task-30 / решение автора 02.01.2027: по умолчанию игра подставляет «умные» зоны —
 * атаку в слабое место врага и защиту от наиболее вероятного удара. Ручной выбор
 * (в т.ч. сохранённый после F5) сохраняется; авто-выбор пересчитывается каждый ход.
 */
function initialManualZones(battle: BattleState): { attackZones: AttackZone[]; defenseZones: AttackZone[] } | null {
  const saved = battle.selectedZones;
  const savedValid =
    saved &&
    isValidZoneSelection(saved.attackZones, BALANCE.combat.attackZonesMax) &&
    isValidZoneSelection(saved.defenseZones, BALANCE.combat.defenseZonesMax);
  if (saved && savedValid && saved.auto !== true) {
    return { attackZones: [...saved.attackZones], defenseZones: [...saved.defenseZones] };
  }
  return null;
}

export function BattleScreen({
  battle,
  game,
  summary,
  onTurn,
  onClose,
  onUseItem,
  onZoneChange,
  onDismissTutorial,
  defeatInDungeon = false,
}: Props) {
  // #21 + task-30: восстанавливаем ручной выбор после F5; старые/повреждённые значения
  // и новый бой получают «умные» рекомендации (атака — слабое место, защита — вероятный удар).
  // Старые пары до загрузки сведены к одной зоне (normalizeWorldSave), здесь — страховка.
  const [manualZones, setManualZones] = useState<{ attackZones: AttackZone[]; defenseZones: AttackZone[] } | null>(
    () => initialManualZones(battle),
  );
  const zonesManual = manualZones !== null;
  // Авто-рекомендации — вычисляемое значение (не состояние): пересчитываются на каждом
  // изменении боя, как «умная» тактика в E-эталоне; ручной выбор хранится отдельно.
  const suggestedZones = suggestPlayerZones(battle);
  const attackZones = manualZones ? manualZones.attackZones : suggestedZones.attackZones;
  const defenseZones = manualZones ? manualZones.defenseZones : suggestedZones.defenseZones;
  const [abilityId, setAbilityId] = useState<string>('');
  const [comboId, setComboId] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Журнал боя сворачиваемый; на узких (портретных) экранах по умолчанию свёрнут.
  const [logOpen, setLogOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 820,
  );
  // #12: в v3-бою доступны только открытые таблицей приёмы и связки. Пока она пуста —
  // специальных действий нет (у v2-боёв поля playerCombos нет, доступны все связки).
  const allowedCombos =
    battle.playerCombos === undefined ? COMBOS : COMBOS.filter((c) => battle.playerCombos?.includes(c.id));
  const hasSpecial = battle.player.abilities.length > 0 || allowedCombos.length > 0;
  // Мобильные вкладки боя: зоны / приёмы / журнал (на десктопе все секции видны сразу).
  const [mobileTab, setMobileTab] = useState<MobileTab>(hasSpecial ? 'abilities' : 'zones');
  const [shake, setShake] = useState<'player' | 'enemy' | null>(null);
  // Обучающая подсказка про блок/пробитие показывается до конца первого боя.
  const [tutorialHidden, setTutorialHidden] = useState(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  const prevHp = useRef<{ player: number; enemy: number }>({ player: battle.player.hp, enemy: battle.enemy.hp });

  const ended = battle.status !== 'ongoing';
  const dungeonDefeat = ended && battle.status === 'defeat' && defeatInDungeon;

  useEffect(() => {
    if (logOpen && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [battle.log.length, logOpen]);

  useEffect(() => {
    const prev = prevHp.current;
    if (battle.player.hp < prev.player) {
      setShake('player');
      const t = window.setTimeout(() => setShake(null), 450);
      prevHp.current = { player: battle.player.hp, enemy: battle.enemy.hp };
      return () => window.clearTimeout(t);
    }
    if (battle.enemy.hp < prev.enemy) {
      setShake('enemy');
      const t = window.setTimeout(() => setShake(null), 450);
      prevHp.current = { player: battle.player.hp, enemy: battle.enemy.hp };
      return () => window.clearTimeout(t);
    }
    prevHp.current = { player: battle.player.hp, enemy: battle.enemy.hp };
    return undefined;
  }, [battle.player.hp, battle.enemy.hp]);

  const player = battle.player;
  const enemy = battle.enemy;
  // #21: у новых видов/боссов свои спрайты или эмодзи; legacy-бой (v3) сохраняет старый спрайт,
  // в том числе старого Псионика-Владыку 4-го уровня.
  const enemyDef = battle.rules === 'v3'
    ? ENEMY_BY_ID[battle.enemyId] ?? WORLD21_ENEMY_BY_ID[battle.enemyId]
    : WORLD21_ENEMY_BY_ID[battle.enemyId] ?? ENEMY_BY_ID[battle.enemyId];
  const playerHpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
  const enemyHpPct = Math.max(0, Math.min(100, (enemy.hp / enemy.maxHp) * 100));

  const ability = abilityId ? ABILITY_BY_ID[abilityId] : undefined;
  const combo = comboId ? COMBO_BY_ID[comboId] : undefined;

  const chooseAbility = (id: string) => {
    setComboId('');
    setAbilityId((prev) => (prev === id ? '' : id));
  };
  const chooseCombo = (id: string) => {
    setAbilityId('');
    setComboId((prev) => (prev === id ? '' : id));
  };

  const toggleAttackZone = (zone: AttackZone) => {
    const next = toggleZone(attackZones, zone, BALANCE.combat.attackZonesMax);
    setManualZones({ attackZones: next, defenseZones: [...defenseZones] });
    onZoneChange?.(next, defenseZones);
  };
  const toggleDefenseZone = (zone: AttackZone) => {
    const next = toggleZone(defenseZones, zone, BALANCE.combat.defenseZonesMax);
    setManualZones({ attackZones: [...attackZones], defenseZones: next });
    onZoneChange?.(attackZones, next);
  };
  const resetZonesToRecommendation = () => {
    const suggested = suggestPlayerZones(battle);
    setManualZones(null);
    onZoneChange?.(suggested.attackZones, suggested.defenseZones, true);
  };

  const canAct = (): boolean => {
    if (ended) return false;
    if (!isValidZoneSelection(defenseZones, BALANCE.combat.defenseZonesMax)) return false;
    // Связка, как и обычная атака, требует выбранной одной зоны: в неё бьют все шаги.
    if (combo) return player.spirit >= combo.spiritCost && isValidZoneSelection(attackZones, BALANCE.combat.attackZonesMax);
    if (ability) {
      if (player.spirit < ability.spiritCost) return false;
      if (NON_STRIKE.has(ability.id)) return true;
      return isValidZoneSelection(attackZones, BALANCE.combat.attackZonesMax);
    }
    return isValidZoneSelection(attackZones, BALANCE.combat.attackZonesMax);
  };

  const submit = () => {
    if (!canAct()) {
      setErrorMsg('Проверьте выбор: выберите по одной зоне атаки и защиты, способность должна быть по силам.');
      return;
    }
    setErrorMsg(null);
    const action: PlayerAction = {
      // Выбранная зона уходит и для связки: все её шаги бьют в эту зону.
      attackZones: [...attackZones],
      defenseZones: [...defenseZones],
      abilityId: abilityId || undefined,
      comboId: comboId || undefined,
      selectedZones: {
        attackZones: [...attackZones],
        defenseZones: [...defenseZones],
        ...(zonesManual ? {} : { auto: true }),
      },
    };
    onTurn(action);
    // Приём действует один ход, выбранные зоны сохраняются.
    setAbilityId('');
    setComboId('');
  };

  const playerAbilities = ABILITIES.filter((a) => player.abilities.includes(a.id));

  // Строка следующего действия и его стоимость (после связки выбор сбрасывается — снова обычная атака).
  const nextActionLabel = combo ? `связка «${combo.name}»` : ability ? `приём «${ability.name}»` : 'обычная атака';
  const nextActionCost = combo ? combo.spiritCost : ability ? ability.spiritCost : 0;
  const submitText = combo
    ? `Выполнить связку «${combo.name}» · ${combo.spiritCost} ед. заряда`
    : ability
      ? `Применить «${ability.name}» · ${ability.spiritCost} ед. заряда`
      : 'Совершить ход · обычная атака';

  // Краткий итог прошлого хода для мобильной сводки: нанесено/получено + последние записи журнала.
  const lastTurn = summarizeLastTurn(battle);
  const lastTurnText = lastTurn ? lastTurn.lines.slice(-2).join(' ') : 'Ходов ещё не было.';

  // Обучение первому бою: реальные числа из журнала (если блок/пробитие уже были) и пример на этом противнике.
  const tutorialOn = !game.settings.battleTutorialDone && !ended && !tutorialHidden;
  const blockedExample = [...battle.log].reverse().find((e) => e.text.includes('Цель блокирует'));
  const brokenExample = [...battle.log].reverse().find((e) => e.text.includes('Блок пробит'));
  const sampleRoll = Math.round((Math.round(player.minDamage) + Math.round(player.maxDamage)) / 2);
  const sampleBase = sampleRoll * player.damageMultiplier;
  const sampleArmor = enemy.armor[2];
  const sampleBlocked = Math.max(1, Math.round(sampleBase * (1 - BALANCE.combat.blockReduction) - sampleArmor));
  const sampleBroken = Math.max(1, Math.round(sampleBase - sampleArmor));
  const derivedNow = recalcDerived(game.character, game.equipment);
  // Одинаковые расходники показываем одной кнопкой с количеством: нажатие списывает
  // ровно одну единицу (первый UID группы), а не дублирует кнопки.
  const stimulantGroups: { item: GameState['inventory'][number]; count: number }[] = [];
  for (const item of game.inventory) {
    if (!item.use || (!item.use.hp && !item.use.spirit)) continue;
    const existing = stimulantGroups.find((group) => group.item.id === item.id);
    if (existing) existing.count += 1;
    else stimulantGroups.push({ item, count: 1 });
  }

  const effectsOf = (who: 'player' | 'enemy') => {
    const list = who === 'player' ? player.effects : enemy.effects;
    if (list.length === 0) return null;
    return (
      <div className="m-sum-effects">
        {list.map((e) => (
          <span key={e.id} className={`effect-chip effect-${e.kind}`}>
            {e.name} · {e.turnsLeft} х.
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className={`battle-screen mobile-tab-${mobileTab}`}>
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Бой · ход {battle.turn}</span>
        </div>
        <div className="top-bar-right">
          <span className="hint-text small">Противник: {battle.behavior === 'aggressive' ? 'агрессивный' : battle.behavior === 'defensive' ? 'защитный' : 'тактический'}</span>
        </div>
      </header>

      <main className="battle-layout">
        {/* Мобильная сводка: видна только на узких экранах, всегда перед глазами. */}
        <section className="battle-mobile-summary" aria-label="Сводка боя">
          <div className="m-sum-row">
            <div className="m-sum-side">
              <div className="m-sum-name">{player.name}</div>
              <div className="m-sum-stats">
                <span><b>{player.hp}</b>/{player.maxHp} HP</span>
                <span>Заряд <b>{player.spirit}</b>/{player.maxSpirit}</span>
              </div>
              {effectsOf('player')}
            </div>
            <div className="m-sum-side m-sum-enemy">
              <div className="m-sum-name">{enemy.name}</div>
              <div className="m-sum-stats">
                <span><b>{enemy.hp}</b>/{enemy.maxHp} HP</span>
                <span>Заряд <b>{enemy.spirit}</b>/{enemy.maxSpirit}</span>
              </div>
              {effectsOf('enemy')}
            </div>
          </div>
          <div className="m-sum-last">
            {lastTurn ? (
              <>
                <div className="m-sum-result">
                  Прошлый ход: нанесено <b>{lastTurn.dealt}</b> · получено <b>{lastTurn.received}</b>
                </div>
                <div className="m-sum-detail">{lastTurnText}</div>
              </>
            ) : (
              <div className="m-sum-result">Прошлый ход: ходов ещё не было — выберите действие.</div>
            )}
          </div>
          <div className="m-sum-next">
            Следующее действие: <b>{nextActionLabel}</b> · {nextActionCost} ед. заряда
          </div>
        </section>

        <nav className="battle-mobile-tabs" aria-label="Разделы боя">
          {((['zones', 'abilities', 'journal'] as const).filter((t) => t !== 'abilities' || hasSpecial)).map((t) => (
            <button
              key={t}
              type="button"
              className={`btn btn-small ${mobileTab === t ? 'btn-primary' : 'btn-ghost'}`}
              aria-pressed={mobileTab === t}
              onClick={() => {
                setMobileTab(t);
                // Журнал на мобильном по умолчанию свёрнут — при переходе на вкладку раскрываем его.
                if (t === 'journal') setLogOpen(true);
              }}
            >
              {t === 'zones' ? 'Зоны' : t === 'abilities' ? 'Приёмы' : 'Журнал'}
            </button>
          ))}
        </nav>

        <section className="battle-arena">
          <div className={`fighter-card ${shake === 'player' ? 'hit-shake' : ''}`}>
            <div className="fighter-avatar">
              <img className="fighter-avatar-img player-sprite" src={PLAYER_SPRITE} alt={player.name} draggable={false} />
            </div>
            <div className="fighter-name">{player.name}</div>
            <div className="fighter-sub">Уровень {player.level} · урон {player.minDamage}–{player.maxDamage}</div>
            <div className="bar bar-hp big">
              <div className="bar-fill" style={{ width: `${playerHpPct}%` }} />
              <span className="bar-label">{player.hp} / {player.maxHp}</span>
            </div>
            <div className="bar bar-spirit">
              <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (player.spirit / player.maxSpirit) * 100))}%` }} />
              <span className="bar-label">Заряд {player.spirit} / {player.maxSpirit}</span>
            </div>
            <div className="fighter-sub small">
              Броня: {ALL_ZONES.map((z) => `${ZONE_NAMES[z]} ${player.armor[z]}`).join(' · ')}
            </div>
            <div className="effects-row">
              {player.effects.length === 0 && <span className="hint-text small">Эффектов нет</span>}
              {player.effects.map((e) => (
                <span key={e.id} className={`effect-chip effect-${e.kind}`}>
                  {e.name} ({e.turnsLeft} х.)
                </span>
              ))}
            </div>
          </div>

          <div className="vs-mark">⚔</div>

          <div className={`fighter-card enemy ${shake === 'enemy' ? 'hit-shake' : ''}`}>
            <div className="fighter-avatar">
              {enemyDef?.icon ? (
                <img
                  className="fighter-avatar-img enemy-sprite"
                  src={enemyDef.icon}
                  alt={enemy.name}
                  draggable={false}
                />
              ) : enemyDef?.emoji ? (
                enemyDef.emoji
              ) : battle.behavior === 'aggressive' ? (
                '🪓'
              ) : battle.behavior === 'defensive' ? (
                '🗿'
              ) : (
                '🔮'
              )}
            </div>
            <div className="fighter-name">{enemy.name}</div>
            <div className="fighter-sub">Уровень {enemy.level} · урон {enemy.minDamage}–{enemy.maxDamage}</div>
            <div className="bar bar-hp enemy-bar big">
              <div className="bar-fill" style={{ width: `${enemyHpPct}%` }} />
              <span className="bar-label">{enemy.hp} / {enemy.maxHp}</span>
            </div>
            <div className="bar bar-spirit enemy-bar">
              <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (enemy.spirit / enemy.maxSpirit) * 100))}%` }} />
              <span className="bar-label">Заряд {enemy.spirit} / {enemy.maxSpirit}</span>
            </div>
            <div className="fighter-sub small">
              Броня: {ALL_ZONES.map((z) => `${ZONE_NAMES[z]} ${enemy.armor[z]}`).join(' · ')}
            </div>
            <div className="effects-row">
              {enemy.effects.length === 0 && <span className="hint-text small">Эффектов нет</span>}
              {enemy.effects.map((e) => (
                <span key={e.id} className={`effect-chip effect-${e.kind}`}>
                  {e.name} ({e.turnsLeft} х.)
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="battle-panel">
          <div className="battle-panel-scroll">
            {tutorialOn && (
              <details className="battle-tutorial" open>
                <summary>Как читать урон: блок и пробитие</summary>
                <p>
                  Удар по зоне, которую вы выбрали для защиты, блокируется: урон снижается на{' '}
                  {Math.round(BALANCE.combat.blockReduction * 100)}%. Но с шансом{' '}
                  {Math.round(BALANCE.combat.blockBreakChance * 100)}% блок пробивается — тогда урон идёт полностью.
                  После этого вычитается броня зоны, но не меньше {BALANCE.combat.minHitDamage} урона.
                </p>
                <p>
                  Пример на этом противнике (без крита и бонуса за открытую зону): удар на {sampleRoll} по защищённой
                  груди с бронёй {sampleArmor} даёт {sampleBlocked} урона ({sampleRoll} × {1 - BALANCE.combat.blockReduction} −{' '}
                  {sampleArmor}); если блок пробит — {sampleBroken} урона ({sampleRoll} − {sampleArmor}). Урон в журнале
                  всегда указан уже после блока и брони.
                </p>
                {blockedExample && (
                  <p className="battle-tutorial-log">Из журнала: «{blockedExample.text}»</p>
                )}
                {brokenExample && (
                  <p className="battle-tutorial-log">Из журнала: «{brokenExample.text}»</p>
                )}
                <p>
                  Выбранная зона атаки бьёт по противнику в этот ход (в неё же бьют приёмы и все шаги связки), а
                  выбранная зона защиты работает по его ответному удару. Если вы ещё не выбирали зоны вручную,
                  игра сама подставляет рекомендации: атаку — в слабое место врага, защиту — от наиболее вероятного удара.
                </p>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              setTutorialHidden(true);
              onDismissTutorial?.();
            }}
          >
            Понятно, скрыть подсказку
          </button>
              </details>
            )}
            <div className="zone-picker">
              <div className="section-title">Зоны атаки <span className="muted">(одна зона)</span></div>
              <div className="zone-row">
                {ALL_ZONES.map((z) => (
                  <button
                    key={z}
                    type="button"
                    disabled={ended}
                    className={`zone-btn attack ${attackZones.includes(z) ? 'selected' : ''}`}
                    onClick={() => toggleAttackZone(z)}
                  >
                    {ZONE_NAMES[z]}
                  </button>
                ))}
              </div>
              <div className="hint-text small">
                Обычная атака, атакующие приёмы и все шаги связки бьют в выбранную зону; удар по защищённой
                противником зоне ослабляется блоком.
              </div>

              <div className="section-title mt">Зоны защиты <span className="muted">(одна зона)</span></div>
              <div className="zone-row">
                {ALL_ZONES.map((z) => (
                  <button
                    key={z}
                    type="button"
                    disabled={ended}
                    className={`zone-btn defense ${defenseZones.includes(z) ? 'selected' : ''}`}
                    onClick={() => toggleDefenseZone(z)}
                  >
                    {ZONE_NAMES[z]}
                  </button>
                ))}
              </div>
              <div className="hint-text small">
                Удары в защищённую зону блокируются: урон снижается на {Math.round(BALANCE.combat.blockReduction * 100)}% (шанс
                пробить блок — {Math.round(BALANCE.combat.blockBreakChance * 100)}%). После блока вычитается броня зоны.
              </div>
              <div className="hint-text small">
                {zonesManual
                  ? 'Зоны выбраны вручную. Рекомендации: атака — по слабому месту врага, защита — по наиболее вероятной зоне его удара.'
                  : 'Рекомендации подобраны автоматически: атака — по слабому месту врага, защита — по наиболее вероятной зоне его удара. Нажмите на зону, чтобы выбрать вручную.'}
              </div>
              {zonesManual && (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  disabled={ended}
                  onClick={resetZonesToRecommendation}
                >
                  Вернуть рекомендации
                </button>
              )}
            </div>

            {hasSpecial && (
            <div className="battle-abilities">
              <div className="section-title mt">Приёмы</div>
              <div className="combo-list">
                {playerAbilities.map((a) => {
                  const active = abilityId === a.id;
                  const affordable = player.spirit >= a.spiritCost;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      disabled={ended}
                      className={`combo-card ${active ? 'active' : ''} ${affordable ? '' : 'unaffordable'}`}
                      onClick={() => chooseAbility(a.id)}
                    >
                      <span className="combo-name">{a.name}</span>
                      <span className="combo-cost">{a.spiritCost} ед. заряда</span>
                      <span className="combo-desc">{a.description}</span>
                    </button>
                  );
                })}
                {allowedCombos.map((c) => {
                  const active = comboId === c.id;
                  const affordable = player.spirit >= c.spiritCost;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={ended}
                      className={`combo-card combo-special ${active ? 'active' : ''} ${affordable ? '' : 'unaffordable'}`}
                      onClick={() => chooseCombo(c.id)}
                    >
                      <span className="combo-name">{c.name}</span>
                      <span className="combo-cost">{c.spiritCost} ед. заряда</span>
                      <span className="combo-desc">{c.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}

            {errorMsg && <div className="banner banner-error small">{errorMsg}</div>}
          </div>

          <div className="battle-submit-bar">
            <button type="button" className="btn btn-primary btn-big btn-wide" disabled={!canAct()} onClick={submit}>
              {submitText}
            </button>
          </div>
        </section>

        <section className="battle-log-panel">
          <div className="battle-log-head">
            <div className="section-title">Боевой журнал</div>
            <button
              type="button"
              className="btn btn-ghost btn-small log-toggle"
              aria-expanded={logOpen}
              onClick={() => setLogOpen((v) => !v)}
            >
              {logOpen ? 'Свернуть журнал' : `Развернуть журнал (${battle.log.length})`}
            </button>
          </div>
          {logOpen && (
            <>
              <div className="battle-log" ref={logRef} aria-live="polite">
                {battle.log.map((entry) => (
                  <div key={entry.id} className={`log-entry tone-${entry.tone}`}>
                    <span className="log-turn">{entry.turn}</span>
                    <span className="log-text">{entry.text}</span>
                  </div>
                ))}
              </div>
              <div className="hint-text small">
                Между ходами боя восстанавливается {BALANCE.combat.spiritRegenPerTurn} ед. заряда (если бой не завершился этим ходом).
                Кровотечение и подавление действуют несколько ходов.
              </div>
            </>
          )}
        </section>
      </main>

      {ended && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className={`modal-card result-card result-${battle.status}`}>
            {battle.status === 'victory' && (
              <>
                <h2 className="result-title">Победа!</h2>
                <p>{enemy.name} повержен.</p>
                {summary && (
                  <ul className="result-list">
                    <li>Опыт: +{summary.rewards.exp}</li>
                    <li>Крышки: +{summary.rewards.gold}</li>
                    {summary.rewards.itemId && (
                      <li>
                        Предмет:{' '}
                        {summary.itemPending
                          ? `${summary.itemName ?? 'награда'} — ждёт места в сумке (отложенная награда)`
                          : summary.itemName ?? 'сумка полна — предмет остался у противника'}
                      </li>
                    )}
                    {summary.leveledUp.length > 0 && (
                      <li className="result-levelup">
                        Новый уровень: {summary.leveledUp.join(', ')}! Свободных очков: {game.character.freePoints}
                      </li>
                    )}
                  </ul>
                )}
              </>
            )}
            {battle.status === 'defeat' && (
              <>
                <h2 className="result-title">Поражение</h2>
                <p>
                  {dungeonDefeat
                    ? 'Вы остались в подземелье. Восстановитесь или используйте аптечку и повторите бой — противник ждёт на том же этапе.'
                    : battle.rules === 'v4'
                      ? 'Вы остались в той же локации. Восстановитесь или используйте аптечку и повторите бой — противник ждёт на месте.'
                      : 'Пустошь берёт своё. Вы возрождаетесь в «Убежище 12» с ослабленным здоровьем.'}
                </p>
                {summary && (
                  <ul className="result-list">
                    <li>Опыт: +{summary.rewards.exp}</li>
                    {summary.goldLost > 0 && <li>Потеряно крышек: {summary.goldLost}</li>}
                    {summary.leveledUp.length > 0 && (
                      <li className="result-levelup">
                        Новый уровень: {summary.leveledUp.join(', ')}! Свободных очков: {game.character.freePoints}
                      </li>
                    )}
                  </ul>
                )}
              </>
            )}
            {battle.status === 'draw' && (
              <>
                <h2 className="result-title">Бой прерван</h2>
                <p>Слишком долгая схватка истощила обоих. Наград нет.</p>
              </>
            )}
            <div className="result-state">
              <div className="result-state-line">
                <b>{game.character.name}</b>: здоровье {game.character.hp}/{derivedNow.maxHp} · заряд{' '}
                {game.character.spirit}/{derivedNow.maxSpirit}
              </div>
              {stimulantGroups.length > 0 ? (
                <div className="result-heal-list">
                  {stimulantGroups.map(({ item, count }) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn btn-ghost btn-small"
                      data-consumable-id={item.id}
                      onClick={() => onUseItem(item.uid)}
                    >
                      Использовать «{item.name}»
                      {count > 1 ? ` ×${count}` : ''}
                      {item.use?.hp ? ` (+${item.use.hp} HP)` : ''}
                      {item.use?.spirit ? ` (+${item.use.spirit} ед. заряда)` : ''}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hint-text small">
                  Стимуляторов и антирада нет — их продаёт Скупщик Грэм в «Убежище 12».
                </div>
              )}
              <div className="hint-text small">
                Здоровье вне боя восстанавливается само (+{BALANCE.recovery.hpPerTick} HP раз в{' '}
                {Math.round(BALANCE.recovery.intervalMs / 1000)} с). Заряд — только в бою: +
                {BALANCE.combat.spiritRegenPerTurn} ед. за ход, если бой не завершился этим ходом. Перед следующим боем
                можно подлечиться стимулятором.
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                {dungeonDefeat ? 'Вернуться в подземелье' : 'Вернуться в локацию'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
