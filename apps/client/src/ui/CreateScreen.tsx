import { useMemo, useState } from 'react';
import { ABILITY_BY_ID, AVATARS, COMBOS, FACTIONS, PLAYER_ABILITY_IDS, randomName } from '@urba/shared';
import type { Faction, GameState } from '@urba/shared';
import { createInitialState, recalcDerived } from '@urba/engine';
import {
  factionBonusLines,
  formatChance,
  formatDamageRange,
} from './statFormat';
import './stats.css';

interface Props {
  onCreated: (state: GameState) => void;
  onReset: () => void;
  hasSave: boolean;
}

const FACTIONS_ORDER: Faction[] = ['ark', 'ash', 'rusted', 'anarchy', 'circuit'];
const FACTION_EMBLEMS: Record<Faction, string> = {
  ark: '⚙',
  ash: '🔥',
  rusted: '☣',
  anarchy: '✹',
  circuit: '⚡',
};

export function CreateScreen({ onCreated, onReset, hasSave }: Props) {
  const [faction, setFaction] = useState<Faction>('ark');
  const [name, setName] = useState('');
  const [avatarIndex, setAvatarIndex] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);

  const cfg = FACTIONS[faction];
  const canStart = name.trim().length > 0;

  // Предварительный расчёт тем же путём, что и при создании героя: createInitialState + recalcDerived.
  // Поэтому значения на форме совпадают с первым открытием инвентаря (стартовая экипировка уже учтена).
  const preview = useMemo(() => {
    const state = createInitialState(faction, name.trim() || 'Герой', avatarIndex);
    return recalcDerived(state.character, state.equipment);
  }, [faction, name, avatarIndex]);
  const bonusLines = factionBonusLines(faction, preview);
  const abilities = PLAYER_ABILITY_IDS.map((id) => ABILITY_BY_ID[id]).filter(Boolean);
  const combos = COMBOS;

  const start = () => {
    if (!canStart) return;
    onCreated(createInitialState(faction, name, avatarIndex));
  };

  return (
    <div className="create-screen" style={{ ['--accent' as string]: cfg.colors.accent }}>
      <div className="create-bg-glow" style={{ background: cfg.colors.bg }} />
      <div className="create-head">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Хроники пустоши</span>
        </div>
        {hasSave && (
          <button className="btn btn-ghost btn-small" onClick={() => setConfirmReset(true)}>
            Сбросить сохранение
          </button>
        )}
      </div>

      <div className="create-body">
        <h1 className="create-title">Создание персонажа</h1>
        <p className="create-lead">
          Двадцать второй век. Токсичная пустошь, радиация и руины старого мира. Выберите фракцию, которая поведёт вас
          через пепел, — она определяет оформление и стартовые бонусы героя.
        </p>

        <div className="faction-grid faction-grid-5">
          {FACTIONS_ORDER.map((f) => {
            const c = FACTIONS[f];
            const active = faction === f;
            return (
              <button
                key={f}
                type="button"
                className={`faction-card ${active ? 'active' : ''}`}
                style={{ ['--card-accent' as string]: c.colors.accent }}
                onClick={() => setFaction(f)}
                aria-pressed={active}
              >
                <div className="faction-emblem">{FACTION_EMBLEMS[f]}</div>
                <div className="faction-name">{c.title}</div>
                <div className="faction-desc">{c.description}</div>
              </button>
            );
          })}
        </div>

        <div className="create-row">
          <div className="avatar-picker">
            <div className="field-label">Внешность</div>
            <div className="avatar-box">
              <button
                type="button"
                className="btn btn-ghost arrow-btn"
                aria-label="Предыдущий аватар"
                onClick={() => setAvatarIndex((avatarIndex + AVATARS.length - 1) % AVATARS.length)}
              >
                ←
              </button>
              <div className="avatar-view" title={`Аватар ${avatarIndex + 1} из ${AVATARS.length}`}>
                {AVATARS[avatarIndex]}
              </div>
              <button
                type="button"
                className="btn btn-ghost arrow-btn"
                aria-label="Следующий аватар"
                onClick={() => setAvatarIndex((avatarIndex + 1) % AVATARS.length)}
              >
                →
              </button>
            </div>
            <div className="avatar-dots">
              {AVATARS.map((_, i) => (
                <span key={i} className={`dot ${i === avatarIndex ? 'active' : ''}`} />
              ))}
            </div>
          </div>

          <div className="name-picker">
            <label className="field-label" htmlFor="hero-name">
              Имя героя
            </label>
            <div className="name-row">
              <input
                id="hero-name"
                className="text-input"
                type="text"
                maxLength={20}
                placeholder="Введите имя"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') start();
                }}
                autoFocus
              />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setName(randomName(faction))}
              >
                Случайное имя
              </button>
            </div>
            <div className="hint-text">Имя можно изменить только до начала игры.</div>
          </div>
        </div>

        <section className="create-preview" aria-label="Предварительный расчёт характеристик">
          <div className="create-preview-head">
            <span className="create-preview-title">Предварительный расчёт</span>
            <span className="create-preview-hint">Стартовая экипировка уже учтена</span>
          </div>
          <div className="create-preview-cols">
            <div className="create-preview-main">
              <div className="create-preview-stats">
                <div className="create-preview-cell"><span>Здоровье</span><b>{preview.maxHp}</b></div>
                <div className="create-preview-cell"><span>Заряд</span><b>{preview.maxSpirit}</b></div>
                <div className="create-preview-cell"><span>Урон</span><b>{formatDamageRange(preview.minDamage, preview.maxDamage)}</b></div>
                <div className="create-preview-cell"><span>Крит</span><b>{formatChance(preview.critChance)}</b></div>
                <div className="create-preview-cell"><span>Уклонение</span><b>{formatChance(preview.dodgeChance)}</b></div>
                <div className="create-preview-cell"><span>Парирование</span><b>{formatChance(preview.parryChance)}</b></div>
              </div>
              {bonusLines.length > 0 && (
                <div className="create-preview-bonus">
                  {bonusLines.map((line) => (
                    <div key={line} className="create-preview-bonus-line">{line}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="create-preview-abilities">
              <div className="create-preview-sub">
                Приёмы и связки · стартовый заряд {preview.maxSpirit} ед.
              </div>
              <div className="create-chips">
                {abilities.map((ability) => (
                  <span key={ability.id} className="create-ability-chip">
                    <b>{ability.name}</b> — {ability.spiritCost} ед. заряда
                  </span>
                ))}
                {combos.map((combo) => (
                  <span key={combo.id} className="create-ability-chip combo" title="Связка приёмов">
                    <b>{combo.name}</b> — {combo.spiritCost} ед. заряда
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="create-actions">
          <button type="button" className="btn btn-primary btn-big" disabled={!canStart} onClick={start}>
            Начать игру
          </button>
          {!canStart && <span className="hint-text">Введите имя, чтобы отправиться в пустошь.</span>}
        </div>
      </div>

      {confirmReset && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2>Сбросить сохранение?</h2>
            <p>Весь прогресс персонажа будет безвозвратно удалён с этого устройства.</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmReset(false)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmReset(false);
                  onReset();
                }}
              >
                Да, сбросить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
