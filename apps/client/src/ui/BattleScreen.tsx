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
  ZONE_NAMES,
} from '@urba/shared';
import type { AttackZone, BattleState, GameState, PlayerAction } from '@urba/shared';
import { isValidZoneSelection, toggleZone } from '@urba/engine';
import type { BattleSummary } from './App';

interface Props {
  battle: BattleState;
  game: GameState;
  summary: BattleSummary | null;
  onTurn: (action: PlayerAction) => void;
  onClose: () => void;
}

const NON_STRIKE = new Set(NON_STRIKE_ABILITY_IDS);

export function BattleScreen({ battle, game, summary, onTurn, onClose }: Props) {
  const [attackZones, setAttackZones] = useState<AttackZone[]>([2]);
  const [defenseZones, setDefenseZones] = useState<AttackZone[]>([2, 3]);
  const [abilityId, setAbilityId] = useState<string>('');
  const [comboId, setComboId] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Журнал боя сворачиваемый; на узких (портретных) экранах по умолчанию свёрнут.
  const [logOpen, setLogOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 820,
  );
  const [shake, setShake] = useState<'player' | 'enemy' | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const prevHp = useRef<{ player: number; enemy: number }>({ player: battle.player.hp, enemy: battle.enemy.hp });

  const ended = battle.status !== 'ongoing';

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

  useEffect(() => {
    // Новый ход — сбрасываем выбор приёма.
    setAbilityId('');
    setComboId('');
    setErrorMsg(null);
  }, [battle.turn, battle.status]);

  const player = battle.player;
  const enemy = battle.enemy;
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

  const canAct = (): boolean => {
    if (ended) return false;
    if (!isValidZoneSelection(defenseZones, BALANCE.combat.defenseZonesMax)) return false;
    if (combo) return player.spirit >= combo.spiritCost;
    if (ability) {
      if (player.spirit < ability.spiritCost) return false;
      if (NON_STRIKE.has(ability.id)) return true;
      return isValidZoneSelection(attackZones, BALANCE.combat.attackZonesMax);
    }
    return isValidZoneSelection(attackZones, BALANCE.combat.attackZonesMax);
  };

  const submit = () => {
    if (!canAct()) {
      setErrorMsg('Проверьте выбор: зоны атаки и защиты — 1–2 смежные, способность должна быть по силам.');
      return;
    }
    setErrorMsg(null);
    const action: PlayerAction = {
      attackZones: combo ? [] : [...attackZones],
      defenseZones: [...defenseZones],
      abilityId: abilityId || undefined,
      comboId: comboId || undefined,
    };
    onTurn(action);
  };

  const playerAbilities = ABILITIES.filter((a) => player.abilities.includes(a.id));

  return (
    <div className="battle-screen">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Бой · ход {battle.turn}</span>
        </div>
        <div className="top-bar-right">
          <span className="hint-text small">Противник: {battle.behavior === 'aggressive' ? 'агрессивный' : battle.behavior === 'defensive' ? 'защитный' : 'тактический'}</span>
        </div>
      </header>

      <main className="battle-layout">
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
              {ENEMY_BY_ID[battle.enemyId]?.icon ? (
                <img
                  className="fighter-avatar-img enemy-sprite"
                  src={ENEMY_BY_ID[battle.enemyId]!.icon}
                  alt={enemy.name}
                  draggable={false}
                />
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
          <div className="zone-picker">
            <div className="section-title">Зоны атаки <span className="muted">(до {BALANCE.combat.attackZonesMax}, смежные)</span></div>
            <div className="zone-row">
              {ALL_ZONES.map((z) => (
                <button
                  key={z}
                  type="button"
                  disabled={ended}
                  className={`zone-btn attack ${attackZones.includes(z) ? 'selected' : ''}`}
                  onClick={() => setAttackZones(toggleZone(attackZones, z, BALANCE.combat.attackZonesMax))}
                >
                  {ZONE_NAMES[z]}
                </button>
              ))}
            </div>
            <div className="hint-text small">Атака по зонам в защите противника ослабляется блоком.</div>

            <div className="section-title mt">Зоны защиты <span className="muted">(до {BALANCE.combat.defenseZonesMax}, смежные)</span></div>
            <div className="zone-row">
              {ALL_ZONES.map((z) => (
                <button
                  key={z}
                  type="button"
                  disabled={ended}
                  className={`zone-btn defense ${defenseZones.includes(z) ? 'selected' : ''}`}
                  onClick={() => setDefenseZones(toggleZone(defenseZones, z, BALANCE.combat.defenseZonesMax))}
                >
                  {ZONE_NAMES[z]}
                </button>
              ))}
            </div>
            <div className="hint-text small">Удары в защищённую зону блокируются: урон снижается на 50% (шанс пробить блок — 25%).</div>
          </div>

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
                  <span className="combo-cost">{a.spiritCost} заряда</span>
                  <span className="combo-desc">{a.description}</span>
                </button>
              );
            })}
            {COMBOS.map((c) => {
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
                  <span className="combo-cost">{c.spiritCost} заряда</span>
                  <span className="combo-desc">{c.description}</span>
                </button>
              );
            })}
          </div>

          {errorMsg && <div className="banner banner-error small">{errorMsg}</div>}

          <button type="button" className="btn btn-primary btn-big btn-wide" disabled={!canAct()} onClick={submit}>
            {combo ? `Выполнить связку «${combo.name}»` : ability ? `Применить «${ability.name}»` : 'Совершить ход'}
          </button>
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
                Заряд восстанавливается на {BALANCE.combat.spiritRegenPerTurn} за ход. Кровотечение и подавление действуют несколько ходов.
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
                      <li>Предмет: {summary.itemName ?? 'сумка полна — предмет остался у противника'}</li>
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
                <p>Пустошь берёт своё. Вы возрождаетесь в «Убежище 12» с ослабленным здоровьем.</p>
                {summary && <p>Потеряно крышек: {summary.goldLost}</p>}
              </>
            )}
            {battle.status === 'draw' && (
              <>
                <h2 className="result-title">Бой прерван</h2>
                <p>Слишком долгая схватка истощила обоих. Наград нет.</p>
              </>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Вернуться в локацию
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
