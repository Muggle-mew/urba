// Панель чата в макете локации. Чат не реализован (этап A: только заглушки сервисов) —
// панель показывает честную заглушку и не имитирует переписку или работающий онлайн.
// Пока сервер отключён, чат по умолчанию свёрнут в одну строку, чтобы не занимать место над заданиями.
import { useState } from 'react';

export function ChatPanel() {
  const [open, setOpen] = useState(false);
  return (
    <section className={`chat-panel${open ? ' chat-open' : ' chat-collapsed'}`} aria-label="Чат">
      <div className="panel-head chat-head">
        <span className="section-title">Чат</span>
        <span className="chat-status">офлайн<span className="chat-status-detail"> · сервер не подключён</span></span>
        <button
          type="button"
          className="btn btn-ghost btn-small chat-toggle"
          aria-expanded={open}
          aria-controls="chat-body"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Свернуть' : 'Развернуть'}
        </button>
      </div>
      {open && (
        <div id="chat-body" className="chat-body">
          <div className="chat-messages">
            <p className="chat-empty">Чат пустоши появится вместе с сервером. Пока вы один в пустоши.</p>
          </div>
          <div className="chat-input-row">
            <input
              className="text-input chat-input"
              type="text"
              placeholder="Сообщение…"
              aria-label="Сообщение в чат"
              disabled
            />
            <button type="button" className="btn btn-ghost btn-small" disabled>
              Отправить
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
