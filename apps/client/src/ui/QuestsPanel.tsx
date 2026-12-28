// Панель заданий: активные задания с прогрессом; клик по заданию открывает окно с описанием,
// наградой и подсказкой «куда идти» — локации цели и маршрут от текущей локации.
// Цели сортируются движком (rankQuestTargets): сначала подходящие по уровню и ближайшие по времени,
// остальные остаются в списке. Статус «Готово к сдаче» единый для всех типов заданий, с именем получателя.
import { useState } from 'react';
import { LOCATION_BY_ID, NPC_BY_ID, QUEST_BY_ID, getItemDef, levelRangeText } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { questProgress, rankQuestTargets } from '@urba/engine';

const TYPE_LABELS: Record<string, string> = {
  kill: 'Убийство',
  fetch: 'Добыча',
  visit: 'Визит',
};

interface Props {
  game: GameState;
}

export function QuestsPanel({ game }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const active = game.quests.filter((q) => q.status !== 'rewarded');

  const openDef = openId ? QUEST_BY_ID[openId] : undefined;
  const openState = openId ? game.quests.find((q) => q.id === openId) : undefined;

  const rankedTargets = openId ? rankQuestTargets(game, openId) : [];
  const giver = openDef ? NPC_BY_ID[openDef.npcId] : undefined;
  const giverLocation = giver ? LOCATION_BY_ID[giver.locationId] : undefined;
  const rewardItem = openDef?.rewards.itemId ? getItemDef(openDef.rewards.itemId) : undefined;
  const openProgress = openId ? questProgress(game, openId) : 0;
  const openReady = Boolean(openDef && openProgress >= openDef.count);

  return (
    <section className="quests-panel" aria-label="Задания">
      <div className="panel-head">
        <span className="section-title">Задания</span>
        <span className="hint-text small">{active.length > 0 ? `${active.length} в работе · нажмите на задание` : 'нет активных'}</span>
      </div>

      {active.length === 0 && (
        <p className="hint-text small quests-empty">
          Активных заданий нет. Загляните к Смотрителю Мирону в «Убежище 12» — он выдаёт поручения.
        </p>
      )}

      <ul className="quest-list">
        {active.map((qs) => {
          const def = QUEST_BY_ID[qs.id];
          if (!def) return null;
          const progress = questProgress(game, qs.id);
          const ready = progress >= def.count;
          const giverName = NPC_BY_ID[def.npcId]?.name;
          const statusText = ready ? 'Готово к сдаче' : `${progress} / ${def.count}`;
          const pct = Math.min(100, Math.round((progress / Math.max(1, def.count)) * 100));
          return (
            <li key={qs.id}>
              <button
                type="button"
                className={`quest-row-btn${ready ? ' ready' : ''}`}
                onClick={() => setOpenId(qs.id)}
              >
                <span className="quest-row-main">
                  <span className="quest-row-title">{def.title}</span>
                  <span className="quest-row-sub">
                    {statusText}
                    {giverName ? ` · ${giverName}` : ''}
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
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Задание: ${openDef.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenId(null);
          }}
        >
          <div className="modal-card quest-modal">
            <div className="location-kicker">Задание · {TYPE_LABELS[openDef.type] ?? openDef.type}</div>
            <h2 className="quest-modal-title">{openDef.title}</h2>
            <p className="quest-modal-desc">{openDef.description}</p>
            <div className="quest-modal-line">
              Прогресс: {openProgress} / {openDef.count}
              {openReady ? ' · готово к сдаче' : ''}
            </div>
            <div className="quest-modal-line">
              Награда: {openDef.rewards.exp} опыта, {openDef.rewards.gold} крышек
              {rewardItem ? `, предмет «${rewardItem.name}»` : ''}
            </div>
            {openDef.rewardAlternatives?.length ? (
              <div className="quest-modal-line">
                Если «{rewardItem?.name ?? 'основной предмет'}» уже есть у героя, при сдаче можно выбрать:{' '}
                {openDef.rewardAlternatives
                  .map((a) => `«${getItemDef(a.itemId)?.name ?? a.itemId}»`)
                  .join(', ')}
                .
              </div>
            ) : null}

            <div className="section-title small">Куда идти</div>
            {rankedTargets.length === 0 && <p className="hint-text small">Место выполнения не найдено.</p>}
            <ul className="quest-targets">
              {rankedTargets.map(({ loc, route, suitable, here }) => (
                <li key={loc.id} className={`quest-target${suitable ? ' quest-target-suitable' : ''}`}>
                  <div className="quest-target-name">
                    {loc.name} <span className="tag tag-muted">{levelRangeText(loc.levelRange)}</span>
                    {here && <span className="tag tag-quest">вы здесь</span>}
                    {suitable && !here && <span className="tag tag-quest">подходит по уровню</span>}
                    {!suitable && <span className="tag tag-muted">не по уровню</span>}
                  </div>
                  {here ? (
                    <div className="quest-target-route">Цель находится в текущей локации.</div>
                  ) : route ? (
                    <div className="quest-target-route">
                      Маршрут: {route.path.map((id) => LOCATION_BY_ID[id]?.name ?? id).join(' → ')} · ~{route.seconds} с
                    </div>
                  ) : (
                    <div className="quest-target-route">Маршрут не найден.</div>
                  )}
                </li>
              ))}
            </ul>
            {rankedTargets.length > 1 && (
              <p className="hint-text small">
                Сначала показаны подходящие вам по уровню и ближайшие по времени. Остальные локации тоже можно
                посетить — маршрут доступен в любой момент.
              </p>
            )}

            {giver && (
              <div className="hint-text small">
                {openReady
                  ? `Задание готово к сдаче. Вернитесь к получателю награды: ${giver.name} («${giverLocation?.name ?? giver.locationId}»).`
                  : `Сдать задание: ${giver.name} («${giverLocation?.name ?? giver.locationId}»).`}
              </div>
            )}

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
