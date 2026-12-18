import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { href } from '../lib/router';

// Тестовый вход: суперадмин переключается в тестовые роли без Telegram и возвращается обратно.
// Сервер (функция qa-login) проверяет JWT суперадмина; пускает только в аккаунты qa_*.

const ROLES: Array<{ tg: string; label: string; note: string }> = [
  { tg: 'qa_free_1', label: 'Free 1', note: 'Free, є свій профіль' },
  { tg: 'qa_free_2', label: 'Free 2', note: 'Free, є свій профіль' },
  { tg: 'qa_pro_1', label: 'Pro 1', note: 'Pro-підписка' },
  { tg: 'qa_pro_2', label: 'Pro 2', note: 'Pro-підписка' },
  { tg: 'qa_admin_1', label: 'Admin 1', note: 'адміністратор без Pro' },
  { tg: 'qa_admin_2', label: 'Admin 2', note: 'адміністратор без Pro' },
];

export function QaPage() {
  const { profile, isSuperAdmin, loginAsQa, qaOrigin, returnFromQa } = useAuth();
  const [suffix, setSuffix] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isSuperAdmin && !qaOrigin) {
    return (
      <div className="page narrow">
        <h1>Тестовий вхід</h1>
        <p className="hint">Доступно лише суперадміністратору.</p>
      </div>
    );
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (tg: string, n?: string) =>
    run(async () => {
      await loginAsQa(tg, n);
      location.hash = href.players();
    });

  const newNick = `qa_ui_${suffix.toLowerCase().replace(/[^a-z0-9_]/g, '')}`;

  return (
    <div className="page narrow">
      <h1>Тестовий вхід</h1>
      <p className="hint">
        Перемикання між тестовими ролями без Telegram — щоб перевірити, що бачить кожна роль. Лише тестові акаунти <code>qa_*</code>. Ваш
        акаунт запам'ятовується: повернутися можна кнопкою нижче або в жовтій смузі вгорі.
      </p>

      {qaOrigin && (
        <div className="card row between wrap gap">
          <span>
            Зараз ви — <b>@{profile?.telegram}</b>
          </span>
          <button className="btn btn--primary" disabled={busy} onClick={() => run(returnFromQa)}>
            Повернутися до @{qaOrigin}
          </button>
        </div>
      )}

      <h2>Увійти як</h2>
      <div className="qa-roles">
        {ROLES.map((r) => (
          <button
            key={r.tg}
            className={`btn qa-role${profile?.telegram === r.tg ? ' qa-role--current' : ''}`}
            disabled={busy || profile?.telegram === r.tg}
            onClick={() => switchTo(r.tg)}
          >
            <b>{r.label}</b>
            <span className="muted small">
              @{r.tg} · {r.note}
            </span>
          </button>
        ))}
      </div>

      <h2>Новий користувач</h2>
      <p className="hint">Як перший вхід через Telegram: акаунт без профілю гравця. Якщо гравця з таким ніком уже внесли — профіль стане його.</p>
      <form
        className="card add-admin"
        onSubmit={(e) => {
          e.preventDefault();
          if (suffix) void switchTo(newNick, name || undefined);
        }}
      >
        <input value={suffix} placeholder="суфікс ніку, напр. anna" onChange={(e) => setSuffix(e.target.value)} aria-label="Суфікс ніку" />
        <input value={name} placeholder="Ім'я (необов'язково)" onChange={(e) => setName(e.target.value)} aria-label="Ім'я" />
        <button type="submit" className="btn btn--primary" disabled={busy || !suffix}>
          Увійти як @{newNick}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
