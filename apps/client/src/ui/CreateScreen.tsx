import { useMemo, useState } from 'react';
import { AVATARS, factionConfig, randomName } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { createStageAInitialState, createWorldInitialState, recalcDerived } from '@urba/engine';
import { formatChance, formatDamageRange } from './statFormat';
import './stats.css';

interface Props {
  onCreated: (state: GameState) => void | Promise<void>;
  onReset: () => void;
  hasSave: boolean;
  /** Ошибка сохранения нового профиля (например, хранилище недоступно). */
  saveError?: string | null;
  /** #21: создание героя мира трёх карт (v4) вместо этапа A (v3). */
  mode?: 'stage-a' | 'world';
  /** Пояснение над формой (например, о повреждённом старом профиле). */
  notice?: string | null;
}

export function CreateScreen({ onCreated, onReset, hasSave, saveError, mode = 'stage-a', notice }: Props) {
  const [name, setName] = useState('');
  const [avatarIndex, setAvatarIndex] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);

  const cfg = factionConfig(null);
  const canStart = name.trim().length > 0;

  // Предварительный расчёт тем же путём, что и при создании героя: createStageAInitialState + recalcDerived.
  // Стартовая экипировка уже учтена; фракции у нового героя нет.
  const preview = useMemo(() => {
    const state = mode === 'world'
      ? createWorldInitialState(name.trim() || 'Герой', avatarIndex)
      : createStageAInitialState(name.trim() || 'Герой', avatarIndex);
    return recalcDerived(state.character, state.equipment);
  }, [name, avatarIndex, mode]);

  const start = () => {
    if (!canStart) return;
    void onCreated(
      mode === 'world' ? createWorldInitialState(name, avatarIndex) : createStageAInitialState(name, avatarIndex),
    );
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
          {mode === 'world' ? (
            <>
              Двадцать второй век. Три карты пустоши — Острог, Соль и Кузня — и путь до 30-го уровня. Вы начинаете
              нейтралом в Убежище 12; присягнуть одной из пяти сторон можно с 11-го уровня. Старые 26 вещей остаются,
              к ним добавляются 52 новых.
            </>
          ) : (
            <>
              Двадцать второй век. Токсичная пустошь, радиация и руины старого мира. Вы начинаете путь нейтралом — без
              фракции и её бонусов. Присягнуть одной из пяти сторон можно будет после 10-го уровня.
            </>
          )}
        </p>
        {notice && (
          <div className="banner banner-error" role="status">
            <span>{notice}</span>
          </div>
        )}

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
                onClick={() => setName(randomName(null))}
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
            </div>
            <div className="create-preview-abilities">
              <div className="create-preview-sub">Старт нейтрала</div>
              <div className="hint-text">
                {mode === 'world'
                  ? 'До присяги доступна только базовая атака — без навыков и связок. Присяга — с 11-го уровня; Контур открывается вместе с Кузней с 20-го.'
                  : 'До присяги доступна только базовая атака — без навыков и связок. Фракция выбирается после 10-го уровня, присяга — с 11-го.'}
              </div>
            </div>
          </div>
        </section>

        {saveError && (
          <div className="banner banner-error" role="alert">
            <span>{saveError}</span>
          </div>
        )}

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
