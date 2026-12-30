// #12: экран восстановления профиля v3. Показывается, когда сохранение не удалось
// прочитать (read-error/unavailable) или оно повреждено/неполно (corrupt).
// До успешного чтения или явного сброса создание героя недоступно — запись поверх
// исходника запрещена. «Сбросить профиль» удаляет только ключ v3 и только после подтверждения.
import { useEffect, useRef, useState } from 'react';
import type { StageASaveProblem } from '@urba/engine';

export type RecoveryKind = 'corrupt' | 'read-error' | 'unavailable';

interface Props {
  kind: RecoveryKind;
  problem?: StageASaveProblem;
  busy: boolean;
  error: string | null;
  onRetry: () => void;
  onReload: () => void;
  onReset: () => void;
}

const PROBLEM_TEXT: Record<StageASaveProblem, string> = {
  json: 'Запись не читается как JSON.',
  'not-object': 'Запись не похожа на сохранение героя.',
  version: 'Профиль сохранён другой версией игры; перенос старых героев не выполняется.',
  character: 'В профиле не хватает обязательных данных героя.',
  inventory: 'Повреждён список предметов.',
  equipment: 'Повреждена экипировка.',
  location: 'Указана неизвестная локация.',
  travel: 'Повреждено незавершённое путешествие.',
  quests: 'Повреждён список заданий.',
  dungeon: 'Повреждено состояние подземелья.',
  battle: 'Повреждено состояние сохранённого боя.',
  settings: 'Повреждены настройки.',
  structure: 'В сохранении не хватает обязательных полей.',
};

function leadText(kind: RecoveryKind, problem?: StageASaveProblem): string {
  if (kind === 'read-error') {
    return 'Браузер не дал прочитать сохранение героя. Это не значит, что профиль потерян: исходная запись осталась на месте.';
  }
  if (kind === 'unavailable') {
    return 'Хранилище браузера сейчас недоступно, поэтому прочитать профиль нельзя. Исходная запись не изменена.';
  }
  return `Сохранение повреждено или неполное. ${problem ? PROBLEM_TEXT[problem] : ''}`.trim();
}

export function SaveRecoveryScreen({ kind, problem, busy, error, onRetry, onReload, onReset }: Props) {
  const [confirmReset, setConfirmReset] = useState(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  // Фокус на заголовке: экран читается скринридером и не оставляет фокус за пределами диалога.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="save-recovery">
      <div className="save-recovery-card" role="alertdialog" aria-modal="true" aria-labelledby="save-recovery-title">
        <div className="save-recovery-mark" aria-hidden="true">
          ⚠
        </div>
        <h1 id="save-recovery-title" tabIndex={-1} ref={titleRef}>
          Не удалось открыть профиль
        </h1>
        <p className="save-recovery-lead">{leadText(kind, problem)}</p>
        <p className="save-recovery-note">
          Пока чтение не удастся или вы явно не сбросите профиль, игра не создаёт нового героя и не записывает поверх
          сохранения. Повторите чтение после восстановления доступа к хранилищу.
        </p>
        {error && (
          <div className="banner banner-error save-recovery-error" role="alert">
            <span>{error}</span>
          </div>
        )}
        {!confirmReset ? (
          <div className="save-recovery-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onRetry}>
              {busy ? 'Читаем…' : 'Повторить чтение'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onReload}>
              Перезагрузить
            </button>
            <button
              type="button"
              className="btn btn-ghost save-recovery-reset"
              disabled={busy}
              onClick={() => setConfirmReset(true)}
            >
              Сбросить профиль…
            </button>
          </div>
        ) : (
          <div className="save-recovery-confirm" role="group" aria-label="Подтверждение сброса профиля">
            <p>
              Сбросить профиль v3? Герой и его прогресс будут удалены с этого устройства. Старая запись версии v1/v2 для
              отката не затрагивается.
            </p>
            <div className="save-recovery-actions">
              <button type="button" className="btn btn-danger" disabled={busy} onClick={onReset}>
                Да, сбросить профиль
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => setConfirmReset(false)}
              >
                Отмена
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
