import { useEffect, useState } from 'react';
import { addFlag, removeMyFlag, superadminPlayerFlags, superadminRemoveFlag, type AdminFlagEntry } from '../lib/api';
import { fmtDate } from '../lib/format';
import { levelByValue } from '../lib/levels';
import { href } from '../lib/router';
import type { PlayerFlag } from '../lib/types';

// Позначки адміністраторів складаються: публічно видно напрямок, скільки адміністраторів
// позначили, і дату першої позначки, але не імена. Колір рахує база: 1–2 — жовта, від 3 — червона.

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
  // дата нерозривна — «2026 р.» не переноситься окремим рядком (PRO-CARD-12)
  const date = fmtDate(f.first_at, false).replace(/ /g, '\u00a0');
  return f.admins === 1
    ? `Позначка від 1 адміністратора · ${date}`
    : `Позначки від ${f.admins} адміністраторів · з ${date}`;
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
 * Комірка таблиці. Помаранчевий щиток системи бачать усі; щиток адміністраторів приходить
 * лише Pro й адміністраторам (решті база його не віддає, тож і натяку на нього немає).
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
  /** Суперадмін бачить, хто з адмінів поставив позначку, і може її зняти. */
  isSuperAdmin?: boolean;
  /** Своя картка: собі позначку не ставлять. */
  isOwner: boolean;
  /** Чи бачить користувач позначки адміністраторів (Pro або адміністратор). */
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
                      <button className="linklike" disabled={busy} onClick={() => confirm(`Зняти позначку адміністратора @${w.admin_telegram}? Повернути її зможе лише він сам.`) && run(() => superadminRemoveFlag(w.id))}>
                        зняти
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {isAdmin && f.mine && (
            <button className="btn btn--sm" disabled={busy} onClick={() => run(() => removeMyFlag(playerId))}>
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
      {/* власнику без Pro цей рядок нічого не дає (PLAYER-UI-07) */}
      {!seesAdminFlags && !isOwner && (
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
            Позначки адміністраторів складаються: 1–2 — жовта («буває»), від {RED_FROM_ADMINS} — червона («систематично»). Користувачі Pro
            й адміністратори бачать кількість і дату, але не імена; сам гравець без Pro позначок не бачить.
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
