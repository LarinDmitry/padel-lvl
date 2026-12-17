import { useState } from 'react';
import { addFlag, removeFlag } from '../lib/api';
import { fmtDate } from '../lib/format';
import type { PlayerFlag } from '../lib/types';

export const DIRECTION_LABEL: Record<PlayerFlag['direction'], string> = {
  under: 'Занижує свій рівень',
  over: 'Завищує свій рівень',
};
export const SEVERITY_LABEL: Record<PlayerFlag['severity'], string> = {
  yellow: 'Буває',
  red: 'Систематично',
};

/** Маленький значок для таблицы: самая серьёзная активная отметка. */
export function FlagIcon({ flags }: { flags: PlayerFlag[] }) {
  if (!flags.length) return null;
  const worst = flags.find((f) => f.severity === 'red') ?? flags[0];
  const title = flags.map((f) => `${SEVERITY_LABEL[f.severity]}: ${DIRECTION_LABEL[f.direction].toLowerCase()}`).join('\n');
  return (
    <span className={`flag-icon flag-icon--${worst.severity}`} title={title}>
      {worst.direction === 'under' ? '▼' : '▲'}
    </span>
  );
}

interface Props {
  playerId: string;
  flags: PlayerFlag[];
  isAdmin: boolean;
  onChange: () => void;
}

/** Блок отметок на карточке игрока + форма для администратора. */
export function FlagsPanel({ playerId, flags, isAdmin, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [severity, setSeverity] = useState<PlayerFlag['severity']>('yellow');
  const [direction, setDirection] = useState<PlayerFlag['direction']>('under');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await addFlag(playerId, severity, direction, note);
      setOpen(false);
      setNote('');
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
          <span className="flag-banner__icon">{f.direction === 'under' ? '▼' : '▲'}</span>
          <div>
            <b>
              {DIRECTION_LABEL[f.direction]} · {SEVERITY_LABEL[f.severity].toLowerCase()}
            </b>
            {f.note && <p>{f.note}</p>}
            <span className="small">
              Позначив адміністратор {f.admin_name ?? '—'}, {fmtDate(f.created_at, false)}
            </span>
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
          ⚑ Додати позначку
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
                <option value="yellow">🟡 Буває</option>
                <option value="red">🔴 Систематично, ловили не раз</option>
              </select>
            </label>
          </div>
          <label>
            Коментар (турнір, дата)
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="напр. Kyiv Open C, березень 2026" />
          </label>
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
    </div>
  );
}
