// InteractiveScene — сцена с фоном и спрайтами, позиционированными в процентах от контейнера.
// Поддерживает два фоновых изображения (landscape для браузера, portrait для мобильных ≤820px).
// Спрайт без src рисуется цветным блоком-плейсхолдером с id; с src — картинкой и подписью label.
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import type { SceneBackgrounds } from '@urba/shared';

export interface SceneSprite {
  id: string;
  /** Путь к изображению (PNG/WebP). Не задан — рисуется плейсхолдер. */
  src?: string;
  /** Подпись: на плейсхолдере и как плашка поверх картинки. */
  label?: string;
  /** Эмодзи-заглушка вместо цветного плейсхолдера (например, у представителей без спрайта). */
  emoji?: string;
  /** Центр спрайта по горизонтали: проценты от ширины контейнера. */
  x: number;
  /** Центр спрайта по вертикали: проценты от высоты контейнера. */
  y: number;
  /** Ширина спрайта: проценты от ширины контейнера. */
  width: number;
  /** Вариант цветового плейсхолдера. */
  tone?: 'city' | 'wild' | 'inner' | 'ruins' | 'npc' | 'enemy' | 'dungeon' | 'action' | 'neutral';
  /** Подсветка (текущая локация, выбранный узел). */
  active?: boolean;
  /** Индивидуальный обработчик; если не задан, вызывается onAreaClick(id). */
  onClick?: () => void;
  /** Доступное имя для скринридера. */
  ariaLabel?: string;
  disabled?: boolean;
}

export interface InteractiveSceneProps {
  /** CSS-фон сцены (градиент/цвет) — подложка, если нет изображений. */
  background: string;
  /** Фоновые изображения: landscape (браузер) и portrait (мобильные ≤820px). */
  backgrounds?: SceneBackgrounds;
  sprites: SceneSprite[];
  /** Клик по спрайту → onAreaClick(id); клик по пустой области → onAreaClick(''). */
  onAreaClick?: (id: string) => void;
  /** Соотношение сторон сцены; по умолчанию портретное 4 / 5. */
  aspectRatio?: string;
  className?: string;
  /** Дополнительный контент поверх сцены (например, линии карты). */
  children?: ReactNode;
}

export function InteractiveScene({
  background,
  backgrounds,
  sprites,
  onAreaClick,
  aspectRatio = '4 / 5',
  className,
  children,
}: InteractiveSceneProps) {
  const handleBackgroundClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onAreaClick?.('');
  };

  const style: CSSProperties = { background, aspectRatio };

  return (
    <div
      className={`interactive-scene${className ? ` ${className}` : ''}`}
      style={style}
      onClick={handleBackgroundClick}
      data-testid="interactive-scene"
    >
      {backgrounds && (
        <picture className="scene-bg-picture">
          <source media="(max-width: 820px)" srcSet={backgrounds.portrait} />
          <img className="scene-bg-img" src={backgrounds.landscape} alt="" draggable={false} />
        </picture>
      )}
      {sprites.map((s) => (
        <button
          key={s.id}
          type="button"
          data-sprite-id={s.id}
          disabled={s.disabled}
          className={`scene-sprite scene-tone-${s.tone ?? 'neutral'}${s.active ? ' active' : ''}${s.src ? ' has-image' : s.emoji ? ' has-emoji' : ''}`}
          style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.width}%` }}
          aria-label={s.ariaLabel ?? s.label ?? s.id}
          aria-pressed={s.active ? true : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (s.onClick) s.onClick();
            else onAreaClick?.(s.id);
          }}
        >
          {s.src ? (
            <>
              <img className="scene-sprite-img" src={s.src} alt={s.label ?? ''} draggable={false} />
              {s.label && <span className="scene-sprite-caption">{s.label}</span>}
            </>
          ) : s.emoji ? (
            <>
              <span className="scene-emoji" aria-hidden="true">{s.emoji}</span>
              {s.label && <span className="scene-sprite-caption">{s.label}</span>}
            </>
          ) : (
            <span className="scene-placeholder">
              {s.label && <span className="scene-placeholder-label">{s.label}</span>}
              <span className="scene-placeholder-id">{s.id}</span>
            </span>
          )}
        </button>
      ))}
      {children}
    </div>
  );
}
