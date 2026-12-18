import { useEffect, useState } from 'react';
import { addFlag, removeMyFlag, superadminPlayerFlags, superadminRemoveFlag, type AdminFlagEntry } from '../lib/api';
import { fmtDate } from '../lib/format';
import { levelByValue } from '../lib/levels';
import { href } from '../lib/router';
import type { PlayerFlag } from '../lib/types';

// Отметки администраторов складываются: публично видно направление, сколько администраторов
// отметили и дату первой отметки, но не имена. Цвет считает база: 1–2 — жёлтая, от 3 — красная.

export const RED_FROM_ADMINS = 3;

export const DIRECTION_LABEL: Record<PlayerFlag['direction'], string> = {
  under: 'Занижує свій рівень',
  over: 'Завищує свій рівень',
};
export const SEVERITY_LABEL: Record<PlayerFlag['severity'], string> = {
  yellow: 'Буває',
  red: 'Систематично',
};

function whoMarked(f: PlayerFlag): string {
  return f.admins === 1
    ? `Позначив адміністратор (1), ${fmtDate(f.first_at, false)}`
    : `Позначили адміністратори (${f.admins}), від ${fmtDate(f.first_at, false)}`;
}

/** Щиток у кольорі позначки: «!» для однієї, число — якщо адміністраторів кілька. */
export type ShieldColor = PlayerFlag['severity'] | 'orange';

export function ShieldIcon({ severity, count = 1, size = 20 }: { severity: ShieldColor; count?: number; size?: number }) {
  return (
    <svg className={`shield shield--${severity}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2 4 5v6.2c0 5 3.4 9.4 8 10.8 4.6-1.4 8-5.8 8-10.8V5l-8-3Z" />
      {count > 1 ? (
        <text className="shield__mark" x="12" y="15.6" textAnchor="middle" fontSize={count > 9 ? 8 : 10.5} fontWeight="800">
          {count > 99 ? '99' : count}
        </text>
      ) : (
        <path className="shield__mark" d="M11 7h2v6.5h-2zM11 15.5h2v2h-2z" />
      )}
    </svg>
  );
}

/** Найсерйозніша позначка: червона важливіша, далі — де більше адміністраторів. */
export function worstFlag(flags: PlayerFlag[]): PlayerFlag | null {
  return [...flags].sort((a, b) => (a.severity === b.severity ? b.admins - a.admins : a.severity === 'red' ? -1 : 1))[0] ?? null;
}

export type Mismatch = { self: number; system: number };

const code = (v: number) => levelByValue(v)?.code ?? '?';
export const MISMATCH_TITLE = 'Самооцінка сильно не збігається з рівнем системи';
export const mismatchDetails = (m: Mismatch) => `Самооцінка ${code(m.self)}, система ${code(m.system)}`;

/**
 * Комірка таблиці. Оранжевый щиток системы видят все; щиток администраторов приходит
 * только Pro и администраторам (остальным база его не отдаёт, так что и намёка на него нет).
 */
export function FlagCell({ flags, mismatch }: { flags: PlayerFlag[]; mismatch: Mismatch | null }) {
  const worst = worstFlag(flags);
  if (!worst && !mismatch) return null;
  return (
    <span className="flag-cell">
      {worst && (
        <span
          title={flags.map((f) => `${DIRECTION_LABEL[f.direction]} · ${SEVERITY_LABEL[f.severity].toLowerCase()}\n${whoMarked(f)}`).join('\n\n')}
        >
          <ShieldIcon severity={worst.severity} count={worst.admins} />
        </span>
      )}
      {mismatch && (
        <span title={`${MISMATCH_TITLE}\n${mismatchDetails(mismatch)}`}>
          <ShieldIcon severity="orange" />
        </span>
      )}
    </span>
  );
}

interface Props {
  playerId: string;
  flags: PlayerFlag[];
  isAdmin: boolean;
  /** Суперадмин видит, кто из админов поставил отметку, и может её снять. */
  isSuperAdmin?: boolean;
  /** Своя карточка: себе отметку не ставят. */
  isOwner: boolean;
  /** Видит ли пользователь отметки администраторов (Pro или администратор). */
  seesAdminFlags: boolean;
  mismatch: Mismatch | null;
  onChange: () => void;
}

/** Блок позначок на картці гравця + дії адміністратора. */
export function FlagsPanel({ playerId, flags, isAdmin, isSuperAdmin = false, isOwner, seesAdminFlags, mismatch, onChange }: Props) {
  const canFlag = isAdmin && !isOwner;
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<PlayerFlag['direction']>('under');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = flags.find((f) => f.mine) ?? null;
  const [who, setWho] = useState<AdminFlagEntry[]>([]);
  useEffect(() => {
    if (isSuperAdmin && flags.length) superadminPlayerFlags(playerId).then(setWho).catch(() => setWho([]));
    else setWho([]);
  }, [isSuperAdmin, playerId, flags]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setOpen(false);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sorted = [...flags].sort((a, b) => b.admins - a.admins);

  return (
    <div className="flags">
      {sorted.map((f) => (
        <div key={f.direction} className={`flag-banner flag-banner--${f.severity}`}>
          <ShieldIcon severity={f.severity} count={f.admins} size={22} />
          <div>
            <b>
              {DIRECTION_LABEL[f.direction]} · {SEVERITY_LABEL[f.severity].toLowerCase()}
            </b>
            <div className="small">{whoMarked(f)}</div>
            {isSuperAdmin && (
              <ul className="flag-admins">
                {who
                  .filter((w) => w.direction === f.direction)
                  .map((w) => (
                    <li key={w.id}>
                      {w.admin_player_id ? (
                        <a href={href.player(w.admin_player_id)}>{w.admin_name ?? w.admin_telegram}</a>
                      ) : (
                        <span>{w.admin_name ?? 'видалений акаунт'}</span>
                      )}
                      {w.admin_telegram && <span className="muted"> @{w.admin_telegram}</span>}
                      <span className="muted"> · {fmtDate(w.created_at, false)}</span>
                      <button className="linklike" disabled={busy} onClick={() => run(() => superadminRemoveFlag(w.id))}>
                        зняти
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {isAdmin && f.mine && (
            <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => run(() => removeMyFlag(playerId))}>
              Зняти мою
            </button>
          )}
        </div>
      ))}
      {mismatch && (
        <div className="flag-banner flag-banner--orange">
          <ShieldIcon severity="orange" size={22} />
          <div>
            <b>{MISMATCH_TITLE}</b>
            <div className="small">{mismatchDetails(mismatch)} · позначка системи, знімається автоматично</div>
          </div>
        </div>
      )}
      {!seesAdminFlags && (
        <p className="hint small">
          Позначки адміністраторів бачать користувачі <a href={href.pro()}>Pro</a>.
        </p>
      )}
      {canFlag && !mine && !open && (
        <button className="btn btn--sm" onClick={() => setOpen(true)}>
          Додати позначку
        </button>
      )}
      {canFlag && open && (
        <div className="card flag-form">
          <label>
            Що робить гравець
            <select value={direction} onChange={(e) => setDirection(e.target.value as PlayerFlag['direction'])}>
              <option value="under">Занижує рівень (грає слабші турніри)</option>
              <option value="over">Завищує рівень (заявляється вище)</option>
            </select>
          </label>
          <p className="hint">
            Позначки адміністраторів складаються: 1–2 — жовта («буває»), від {RED_FROM_ADMINS} — червона («систематично»). Гравець
            бачить кількість і дату, але не імена.
          </p>
          {error && <p className="error small">{error}</p>}
          <div className="row gap">
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => run(() => addFlag(playerId, direction))}>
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
