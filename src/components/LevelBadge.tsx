import { levelByValue, levelColor } from '../lib/levels';

interface Props {
  value: number | null | undefined;
  /** Показувати дробове значення поруч із літерою (для середньої оцінки). */
  showExact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  muted?: boolean;
}

export function LevelBadge({ value, showExact, size = 'md', muted }: Props) {
  const level = levelByValue(value);
  if (!level || value == null) return <span className="badge badge--empty">—</span>;
  return (
    <span
      className={`badge badge--${size}${muted ? ' badge--muted' : ''}`}
      style={{ '--badge': levelColor(value) } as React.CSSProperties}
      title={`${level.code} — ${level.title}${showExact ? ` (середнє ${value.toFixed(2)})` : ''}`}
    >
      {level.code}
      {showExact && <small>{value.toFixed(1)}</small>}
    </span>
  );
}
