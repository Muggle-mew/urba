// #12, PR3/PR4. Предупреждение перед новым стартом: старый герой не переносится.
// Отмена не создаёт новый профиль; подтверждение ведёт к созданию героя под отдельным ключом.
import './styles.css';

interface Props {
  /** Пользователь уже отказался от нового старта — показываем спокойное пояснение. */
  declined: boolean;
  onConfirm: () => void;
  onDecline: () => void;
}

export function StartWarning({ declined, onConfirm, onDecline }: Props) {
  return (
    <div className="stage-a-gate">
      <div
        className="stage-a-gate-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stage-a-gate-title"
      >
        <div className="logo stage-a-gate-logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Хроники пустоши</span>
        </div>
        {!declined ? (
          <>
            <h1 id="stage-a-gate-title" className="stage-a-gate-title">
              Новая версия — новый старт
            </h1>
            <p>
              В игре изменились фракции и начало игры. <b>Старый герой не переносится</b> в новую версию:
              его прогресс, задания и снаряжение останутся в прежнем сохранении.
            </p>
            <ul className="stage-a-gate-list">
              <li>Новый герой начинает как нейтрал — без фракции и её бонусов.</li>
              <li>Фракция выбирается после 10-го уровня, присяга — с 11-го.</li>
              <li>Прежний профиль остаётся в старом сохранении: к нему можно вернуться на прежней версии игры.</li>
            </ul>
            <div className="stage-a-gate-actions">
              <button type="button" className="btn btn-primary btn-big" onClick={onConfirm} autoFocus>
                Начать новую версию
              </button>
              <button type="button" className="btn btn-ghost" onClick={onDecline}>
                Не сейчас
              </button>
            </div>
          </>
        ) : (
          <>
            <h1 id="stage-a-gate-title" className="stage-a-gate-title">
              Новая версия не запущена
            </h1>
            <p>
              Новый профиль не создан. Прежний герой сохранён и доступен на прежней версии игры.
            </p>
            <p className="hint-text">
              Чтобы играть в новую версию, начните новый старт. Старый герой при этом не переносится.
            </p>
            <div className="stage-a-gate-actions">
              <button type="button" className="btn btn-primary btn-big" onClick={onConfirm} autoFocus>
                Начать новую версию
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
