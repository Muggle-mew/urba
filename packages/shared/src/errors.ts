// Общие ошибки.

/** Выбрасывается заглушками будущих серверных функций (сервер, чат, PvP, кооп, торговля). */
export class NotImplementedError extends Error {
  constructor(feature: string) {
    super(`Функция «${feature}» ещё не реализована (задел под будущий мультиплеер).`);
    this.name = 'NotImplementedError';
  }
}
