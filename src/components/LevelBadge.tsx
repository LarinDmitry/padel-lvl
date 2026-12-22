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
      title={`${level.code} — ${level.title}${showExact ? ` (середнє ${dec(value, 2)})` : ''}`}
    >
      {level.code}
      {showExact && <small>{dec(value, 1)}</small>}
    </span>
  );
}

/** Десяткова кома, як і всюди на сайті (PRO-CARD-10): «4,1», а не «4.1». */
const dec = (v: number, digits: number) => v.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits });
