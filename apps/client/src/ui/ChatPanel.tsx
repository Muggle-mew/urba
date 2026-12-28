// Панель чата в макете локации. Чат не реализован (этап A: только заглушки сервисов) —
// панель показывает честную заглушку и не имитирует переписку или работающий онлайн.
export function ChatPanel() {
  return (
    <section className="chat-panel" aria-label="Чат">
      <div className="panel-head">
        <span className="section-title">Чат</span>
        <span className="chat-status">офлайн · сервер не подключён</span>
      </div>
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
    </section>
  );
}
