import { useState } from 'react';
import { addFlag, removeFlag } from '../lib/api';
import { fmtDate } from '../lib/format';
import type { PlayerFlag } from '../lib/types';

// Публично отметка показывается без имени администратора и без комментария:
// игроку видно только «что» и «когда», а не «кто».

export const DIRECTION_LABEL: Record<PlayerFlag['direction'], string> = {
  under: 'Занижує свій рівень',
  over: 'Завищує свій рівень',
};
export const SEVERITY_LABEL: Record<PlayerFlag['severity'], string> = {
  yellow: 'Буває',
  red: 'Систематично',
};

/** Щиток з окличним знаком у кольорі позначки. */
export function ShieldIcon({ severity, size = 20 }: { severity: PlayerFlag['severity']; size?: number }) {
  return (
    <svg className={`shield shield--${severity}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2 4 5v6.2c0 5 3.4 9.4 8 10.8 4.6-1.4 8-5.8 8-10.8V5l-8-3Z" />
      <path className="shield__mark" d="M11 7h2v6.5h-2zM11 15.5h2v2h-2z" />
    </svg>
  );
}

/** Найсерйозніша активна позначка: червона важливіша за жовту. */
export function worstFlag(flags: PlayerFlag[]): PlayerFlag | null {
  return flags.find((f) => f.severity === 'red') ?? flags[0] ?? null;
}

/** Комірка таблиці: щиток або нічого. */
export function FlagCell({ flags }: { flags: PlayerFlag[] }) {
  const worst = worstFlag(flags);
  if (!worst) return null;
  const title = flags.map((f) => `${DIRECTION_LABEL[f.direction]} · ${SEVERITY_LABEL[f.severity].toLowerCase()}`).join('\n');
  return (
    <span className="flag-cell" title={title}>
      <ShieldIcon severity={worst.severity} />
    </span>
  );
}

interface Props {
  playerId: string;
  flags: PlayerFlag[];
  isAdmin: boolean;
  onChange: () => void;
}

/** Блок позначок на картці гравця + форма для адміністратора. */
export function FlagsPanel({ playerId, flags, isAdmin, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [severity, setSeverity] = useState<PlayerFlag['severity']>('yellow');
  const [direction, setDirection] = useState<PlayerFlag['direction']>('under');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await addFlag(playerId, severity, direction);
      setOpen(false);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!flags.length && !isAdmin) return null;

  return (
    <div className="flags">
      {flags.map((f) => (
        <div key={f.id} className={`flag-banner flag-banner--${f.severity}`}>
          <ShieldIcon severity={f.severity} size={22} />
          <div>
            <b>
              {DIRECTION_LABEL[f.direction]} · {SEVERITY_LABEL[f.severity].toLowerCase()}
            </b>
            <div className="small">Позначив адміністратор, {fmtDate(f.created_at, false)}</div>
          </div>
          {isAdmin && (
            <button
              className="btn btn--sm btn--ghost"
              onClick={() => removeFlag(f.id).then(onChange).catch((e) => setError((e as Error).message))}
            >
              Зняти
            </button>
          )}
        </div>
      ))}
      {isAdmin && !open && (
        <button className="btn btn--sm" onClick={() => setOpen(true)}>
          Додати позначку
        </button>
      )}
      {isAdmin && open && (
        <div className="card flag-form">
          <div className="row gap wrap">
            <label>
              Що робить
              <select value={direction} onChange={(e) => setDirection(e.target.value as PlayerFlag['direction'])}>
                <option value="under">Занижує рівень (грає слабші турніри)</option>
                <option value="over">Завищує рівень (заявляється вище)</option>
              </select>
            </label>
            <label>
              Як часто
              <select value={severity} onChange={(e) => setSeverity(e.target.value as PlayerFlag['severity'])}>
                <option value="yellow">Жовта: буває</option>
                <option value="red">Червона: систематично</option>
              </select>
            </label>
          </div>
          <p className="hint">Гравець побачить позначку і дату, але не ваше ім'я.</p>
          {error && <p className="error small">{error}</p>}
          <div className="row gap">
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={submit}>
              Зберегти
            </button>
            <button className="btn btn--sm" onClick={() => setOpen(false)}>
              Скасувати
            </button>
          </div>
        </div>
      )}
      {error && !open && <p className="error small">{error}</p>}
    </div>
  );
}
