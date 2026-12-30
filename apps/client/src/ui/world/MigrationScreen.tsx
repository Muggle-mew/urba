// #21: подтверждение переноса профиля #12 (v3) в мир трёх карт (v4). До нажатия кнопки
// в хранилище ничего не пишется; отмена оставляет профиль #12 без изменений.
import { DUNGEON_BY_ID, ENEMY_BY_ID, LOCATION_BY_ID, WORLD21_LOCATION_BY_ID, worldExpForLevel } from '@urba/shared';
import type { WorldMigrationReport } from '@urba/engine';
import { permitText } from './worldDisplay';

interface Props {
  report: WorldMigrationReport;
  heroName: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function locationName(id: string): string {
  return WORLD21_LOCATION_BY_ID[id]?.name ?? LOCATION_BY_ID[id]?.name ?? id;
}

export function MigrationScreen({ report, heroName, busy, error, onConfirm, onCancel }: Props) {
  const bossName = report.legacyDungeonBossId ? ENEMY_BY_ID[report.legacyDungeonBossId]?.name : undefined;
  const dungeonName = report.legacyDungeonId
    ? DUNGEON_BY_ID[report.legacyDungeonId]?.name ?? report.legacyDungeonId
    : undefined;
  return (
    <div className="migration-screen">
      <div className="migration-card" role="dialog" aria-modal="true" aria-label="Перенос героя в мир трёх карт">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Перенос героя · #21</span>
        </div>
        <h1 className="migration-title">Мир трёх карт ждёт</h1>
        <p className="create-lead">
          Найден герой этапа A: <b>{heroName}</b>, уровень {report.level}. Профиль #12 не изменяется — сначала
          показываем, что произойдёт. Перенос создаст отдельный профиль #21 и точную резервную копию #12.
        </p>

        <div className="migration-grid">
          <div className="migration-box">
            <div className="migration-box-title">Точка появления</div>
            <div className="migration-big">{locationName(report.toLocationId)}</div>
            <div className="hint-text small">Было: {locationName(report.fromLocationId)}</div>
            {report.travelCompleted && (
              <div className="hint-text small">Старый переход завершится сразу при переносе; таймер заново не запускается.</div>
            )}
            {report.deferred && (
              <div className="migration-warn">
                Герой сейчас в старом {report.legacyBattle ? 'бою' : 'походе'}
                {dungeonName ? ` («${dungeonName}»${bossName ? `, босс ${bossName}` : ''})` : ''}.
                Переселение произойдёт после выхода из похода или завершения боя. Награда обработанного боя не
                задваивается; при гибели — штатное возрождение в Убежище 12.
              </div>
            )}
          </div>

          <div className="migration-box">
            <div className="migration-box-title">Допуски</div>
            <div className="migration-big">{permitText(report.permits)}</div>
            <div className="hint-text small">
              Только по месту и уровню. Задания О6/С6 не засчитываются, фиктивных визитов нет.
            </div>
          </div>

          <div className="migration-box">
            <div className="migration-box-title">Опыт</div>
            <div className="migration-big">
              {report.expBefore} → {report.expAfter}
            </div>
            <div className="hint-text small">
              Уровень {report.level} сохраняется. Порог {report.level}-го уровня: {report.oldThreshold} →{' '}
              {report.newThreshold}. Уровни и очки не начисляются.
            </div>
          </div>

          <div className="migration-box">
            <div className="migration-box-title">Фракция</div>
            <div className="migration-big">
              {report.konturRemoved ? 'Контур снят' : report.factionAfter === report.factionBefore ? 'Без изменений' : 'Изменена'}
            </div>
            <div className="hint-text small">
              {report.konturRemoved
                ? 'Герой ниже 20-го уровня становится нейтралом; признак прежней присяги сохраняется. Повторный вход в Контур — с 20-го уровня.'
                : 'Членство, присяга и остальные характеристики сохраняются.'}
            </div>
          </div>
        </div>

        {report.notes.length > 0 && (
          <ul className="migration-notes">
            {report.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}

        <div className="hint-text small">
          Крышки, инвентарь, экипировка, прочность, улучшения, задания и настройки переносятся без изменений. Порог
          20-го уровня в новом профиле — {worldExpForLevel(20)} опыта; старая шкала остаётся в профиле #12 для
          отката. Перед подтверждением будет создана резервная копия, после записи — сверка.
        </div>

        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="modal-actions migration-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
            Остаться в #12
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? 'Переносим…' : 'Перенести и начать в #21'}
          </button>
        </div>
        <p className="hint-text small">
          «Остаться в #12» ничего не записывает. Вернуться к прежней сборке можно в любой момент: ключ #12 остаётся
          на месте, а профиль #21 хранится отдельно.
        </p>
      </div>
    </div>
  );
}
