import { useEffect, useState } from 'react';
import { addAdmin, listAdmins, removeAdmin, type AdminEntry } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { normalizeTelegram } from '../lib/telegram';

/** Суперадмин назначает и снимает администраторов по Telegram-нику. */
export function SuperAdminPage() {
  const { isSuperAdmin, refresh } = useAuth();
  const [admins, setAdmins] = useState<AdminEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [nick, setNick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listAdmins()
      .then(setAdmins)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    if (isSuperAdmin) void load();
  }, [isSuperAdmin]);

  if (!isSuperAdmin) return <p className="page muted">Сторінка доступна лише суперадміністратору.</p>;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const tg = normalizeTelegram(nick);
    if (!tg) return setError('Вкажіть Telegram: @username або посилання t.me/…');
    void run(async () => {
      await addAdmin(tg);
      setNick('');
      setAdding(false);
    });
  };

  return (
    <div className="page narrow">
      <div className="row between">
        <h1>Адміністратори</h1>
        {!adding && (
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Додати адміністратора
          </button>
        )}
      </div>
      <p className="hint">
        Адміністратори ставлять оцінки з більшою вагою та позначки гравцям. Дані Pro вони бачать лише з підпискою. Права
        можна видати й тому, хто ще не входив: вони ввімкнуться при першому вході з цим Telegram.
      </p>

      {adding && (
        <form className="card add-admin" onSubmit={submit}>
          <input autoFocus value={nick} onChange={(e) => setNick(e.target.value)} placeholder="@username або t.me/username" />
          <button type="submit" className="btn btn--primary" disabled={busy}>
            Додати
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAdding(false);
              setNick('');
            }}
          >
            Скасувати
          </button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      {!admins && !error && <p className="muted">Завантаження…</p>}

      {admins && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Telegram</th>
                <th>Гравець</th>
                <th>Призначено</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.telegram} className="no-hover">
                  <td>
                    <b>@{a.telegram}</b>
                    {a.is_superadmin && <span className="tag tag--ok">суперадмін</span>}
                  </td>
                  <td>
                    {a.player_id ? (
                      <a href={href.player(a.player_id)}>{a.display_name}</a>
                    ) : a.has_profile ? (
                      a.display_name
                    ) : (
                      <span className="muted small">ще не входив</span>
                    )}
                  </td>
                  <td className="muted small">{fmtDate(a.created_at, false)}</td>
                  <td className="right">
                    {!a.is_superadmin && (
                      <button
                        className="btn btn--sm btn--ghost"
                        disabled={busy}
                        title="Забрати права адміністратора"
                        onClick={() => run(() => removeAdmin(a.telegram))}
                      >
                        Видалити
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
