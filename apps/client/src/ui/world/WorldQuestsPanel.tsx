// #21: панель заданий мира v4 — активные и готовые к сдаче, прогресс и подсказки, где цель.
import { useState } from 'react';
import {
  WORLD21_LOCATION_BY_ID,
  WORLD21_ENEMY_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_QUEST_BY_ID,
  getWorldItemDef,
} from '@urba/shared';
import type { GameState } from '@urba/shared';
import { worldGetQuestState, worldQuestProgress, worldQuestTargetLocations } from '@urba/engine';
import { activeQuestsText, goldText, npcDativeName, permitText } from './worldDisplay';

interface Props {
  game: GameState;
}

function locationLabel(id: string): string {
  return WORLD21_LOCATION_BY_ID[id]?.name ?? id;
}

export function WorldQuestsPanel({ game }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const active = game.quests.filter((q) => q.status !== 'rewarded');
  // Сначала готовые к сдаче, затем активные; внутри — по коду региона/уровню.
  const sorted = [...active].sort((a, b) => {
    const da = WORLD21_QUEST_BY_ID[a.id];
    const db = WORLD21_QUEST_BY_ID[b.id];
    const readyA = a.status === 'completed' ? 0 : 1;
    const readyB = b.status === 'completed' ? 0 : 1;
    if (readyA !== readyB) return readyA - readyB;
    return (da?.minLevel ?? 0) - (db?.minLevel ?? 0);
  });
  const openDef = openId ? WORLD21_QUEST_BY_ID[openId] : undefined;
  const openState = openId ? worldGetQuestState(game, openId) : undefined;
  const giver = openDef ? WORLD21_NPC_BY_ID[openDef.npcId] : undefined;
  const giverLocation = giver ? WORLD21_LOCATION_BY_ID[giver.locationId] : undefined;
  const openTargetLabel = openDef?.target
    ? openDef.type === 'fetch'
      ? getWorldItemDef(openDef.target)?.name ?? openDef.target
      : openDef.type === 'kill'
        ? WORLD21_ENEMY_BY_ID[openDef.target]?.name ?? openDef.target
        : WORLD21_NPC_BY_ID[openDef.target]?.name ?? openDef.target
    : '';

  return (
    <section className="quests-panel" aria-label="Задания">
      <div className="panel-head">
        <h2 className="section-title">Задания</h2>
        <span className="tag tag-muted" data-active-quests>
          {activeQuestsText(active.length)}
        </span>
      </div>
      {sorted.length === 0 && (
        <p className="hint-text small quests-empty">
          Пока нет активных поручений. Поговорите с NPC в Убежище 12 — у Мирона, Грэма, а затем у местных в Соли и
          Кузне есть работа.
        </p>
      )}
      <ul className="quest-list">
        {sorted.map((qs) => {
          const def = WORLD21_QUEST_BY_ID[qs.id];
          if (!def) return null;
          const progress = worldQuestProgress(game, qs.id);
          const ready = qs.status === 'completed';
          const pct = Math.max(0, Math.min(100, Math.round((progress / Math.max(1, def.count)) * 100)));
          const questGiver = WORLD21_NPC_BY_ID[def.npcId];
          const questGiverLocation = questGiver ? WORLD21_LOCATION_BY_ID[questGiver.locationId] : undefined;
          const turnInText = `${questGiver?.name ?? def.npcId}${questGiverLocation ? `, ${questGiverLocation.name}` : ''}`;
          // Подсказка не отправляет героя 1-го уровня в Кузню: оставляем только узлы, до которых он уже дорос.
          const targets = worldQuestTargetLocations(game, qs.id)
            .filter((id) => (WORLD21_LOCATION_BY_ID[id]?.levelRange[0] ?? 1) <= Math.max(1, game.character.level + 2))
            .map(locationLabel);
          const targetText = targets.length > 0 ? targets.join(' · ') : def.type === 'post' && def.actionLocationId ? locationLabel(def.actionLocationId) : '';
          return (
            <li key={qs.id}>
              <button
                type="button"
                className={`quest-row-btn${ready ? ' ready' : ''}`}
                data-quest-id={qs.id}
                data-quest-ready={ready ? 'true' : 'false'}
                onClick={() => setOpenId(qs.id)}
              >
                <span className="quest-row-main">
                  <span className="quest-row-title">
                    {def.title} <span className="quest-code">{def.code}</span>
                  </span>
                  <span className="quest-row-sub">
                    {ready ? 'Готово к сдаче' : `В работе · ${questGiver?.name ?? def.npcId}`}
                  </span>
                  {ready ? (
                    <span className="quest-row-sub quest-targets-line" data-quest-turnin={qs.id}>
                      Сдать: {turnInText}
                    </span>
                  ) : targetText ? (
                    <span className="quest-row-sub quest-targets-line">Где: {targetText}</span>
                  ) : null}
                </span>
                <span className="quest-progress-wrap">
                  <span className="quest-progress-num">
                    {def.type === 'post' ? (ready ? 'пост' : 'лист') : `${Math.min(progress, def.count)} / ${def.count}`}
                  </span>
                  <span className="quest-progress-bar">
                    <span className="quest-progress-fill" style={{ width: `${pct}%` }} />
                  </span>
                </span>
                <span className="quest-row-chevron" aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ul>

      {openDef && openState && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Задание: ${openDef.title}`}>
          <div
            className="modal-card quest-modal"
            data-quest-modal={openDef.id}
            data-quest-modal-ready={openState.status === 'completed' ? 'true' : 'false'}
          >
            <button type="button" className="modal-close" aria-label="Закрыть задание" onClick={() => setOpenId(null)}>
              ×
            </button>
            <div className="location-kicker">
              Задание {openDef.code} · {openState.status === 'completed' ? 'готово к сдаче' : 'в работе'}
            </div>
            <h2 className="quest-modal-title">{openDef.title}</h2>
            <p className="quest-modal-desc">{openDef.description}</p>
            <div className="quest-modal-line">
              Выдаёт: <b>{giver?.name ?? openDef.npcId}</b>
              {giverLocation ? `, ${giverLocation.name}` : ''}
            </div>
            {openDef.actionLocationId && (
              <div className="quest-modal-line">
                Пост: <b>{locationLabel(openDef.actionLocationId)}</b>. Придите туда и выполните действие «
                {openDef.actionLabel ?? 'действие на посту'}».
              </div>
            )}
            {openDef.requiresVisited?.length ? (
              <div className="quest-modal-line">
                Нужно посетить: {openDef.requiresVisited.map(locationLabel).join(', ')}.
              </div>
            ) : null}
            {openDef.objects?.length ? (
              <div className="quest-modal-line">
                Объекты:
                <ul className="quest-object-list">
                  {openDef.objects.map((o) => (
                    <li key={o.id}>
                      {openState.marks?.includes(o.id) ? '✓ ' : '○ '}
                      {o.label} — {locationLabel(o.locationId)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {openDef.target && openDef.type !== 'post' && (
              <div className="quest-modal-line">
                Цель: {openDef.type === 'kill' ? 'победить' : openDef.type === 'fetch' ? 'принести' : 'навестить'}{' '}
                {openTargetLabel}
                {openDef.type === 'kill' ? ` × ${openDef.count}` : ''}
                {openDef.locationId ? ` (только ${locationLabel(openDef.locationId)})` : ''}
              </div>
            )}
            <div className="quest-modal-line">
              Награда: {openDef.rewards.exp} опыта, {goldText(openDef.rewards.gold)}
              {openDef.rewards.itemId ? `, «${getWorldItemDef(openDef.rewards.itemId)?.name ?? openDef.rewards.itemId}»` : ''}
              {openDef.grantsPermit ? `, ${permitText([openDef.grantsPermit])}` : ''}.
            </div>
            {openDef.rewardAlternatives?.length ? (
              <div className="quest-modal-line">
                Альтернативы при повторной награде: {openDef.rewardAlternatives.map((a) => `«${getWorldItemDef(a.itemId)?.name ?? a.itemId}»`).join(', ')}.
              </div>
            ) : null}
            {openDef.type === 'fetch' && openState.status !== 'completed' && (
              <div className="quest-modal-line hint-text small">
                Ампула сыворотки выпадает с Дрона-стража только при активном задании. Если сумка полна, награда
                подождёт, а задание можно сдать позже.
              </div>
            )}
            <div className="hint-text small" data-quest-hint={openState.status === 'completed' ? 'ready' : 'active'}>
              {openState.status === 'completed'
                ? openDef.type === 'post'
                  ? 'Выполните действие на посту в указанной локации.'
                  : `Вернитесь к ${npcDativeName(giver?.id ?? openDef.npcId, giver?.name)} и сдайте задание.`
                : 'Прогресс сохраняется. Сдавать задание нужно у выдавшего NPC (кроме постов О6/С6).'}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => setOpenId(null)}>
                Понятно
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
