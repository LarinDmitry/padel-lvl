import { useEffect, useState } from 'react';
import { adminSetUser, listProfiles, loginAsTestUser } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { isProActive, type Profile } from '../lib/types';

export function AdminPage() {
  const { isAdmin, session, refresh } = useAuth();
  const [users, setUsers] = useState<Profile[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listProfiles()
      .then(setUsers)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin]);

  if (!isAdmin) return <p className="page muted">Сторінка доступна лише адміністраторам.</p>;

  const act = async (u: Profile, proDays: number | null, admin: boolean | null) => {
    setError(null);
    try {
      await adminSetUser(u.id, proDays, admin);
      await load();
      if (u.id === session?.user.id) await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="page">
      <h1>Користувачі</h1>
      <p className="hint">Видача Pro та ролі адміністратора. Адміністратор бачить усе, ставить позначки, його оцінка відкрита.</p>
      {error && <p className="error">{error}</p>}
      {!users && <p className="muted">Завантаження…</p>}
      {users && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Користувач</th>
                <th>Тариф</th>
                <th>Роль</th>
                <th>Дії</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="no-hover">
                  <td>
                    <b>{u.display_name}</b>
                    {u.is_test && <span className="tag">тест</span>}
                    <div className="muted small">
                      @{u.telegram} · з {fmtDate(u.created_at, false)}
                    </div>
                  </td>
                  <td>{isProActive(u) && !u.is_admin ? `Pro до ${fmtDate(u.pro_until, false)}` : u.is_admin ? 'Pro (адмін)' : 'Free'}</td>
                  <td>{u.is_admin ? '👮 Адміністратор' : 'Гравець'}</td>
                  <td className="row gap wrap">
                    <button className="btn btn--sm" onClick={() => act(u, 30, null)}>
                      +30 днів Pro
                    </button>
                    {u.pro_until && (
                      <button className="btn btn--sm" onClick={() => act(u, 0, null)}>
                        Зняти Pro
                      </button>
                    )}
                    {u.is_test && (
                      <button
                        className="btn btn--sm btn--primary"
                        onClick={() =>
                          loginAsTestUser(u.id)
                            .then(() => {
                              location.hash = href.players();
                            })
                            .catch((e) => setError((e as Error).message))
                        }
                      >
                        Увійти як
                      </button>
                    )}
                    {u.id !== session?.user.id && (
                      <button className="btn btn--sm" onClick={() => act(u, null, !u.is_admin)}>
                        {u.is_admin ? 'Забрати адмінку' : 'Зробити адміном'}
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
