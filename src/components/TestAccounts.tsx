import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { href } from '../lib/router';

// Тестові акаунти для перевірки інтерфейсу за ролями. Входить лише суперадмін (функція qa-login перевіряє його JWT);
// звичайним користувачам ці акаунти та їхні профілі не видно.
export const TEST_ROLES: Array<{ tg: string; label: string; note: string }> = [
  { tg: 'qa_free_1', label: 'Тест Free', note: 'чистий акаунт' },
  { tg: 'qa_pro_1', label: 'Тест Pro', note: 'чистий; Pro видайте в розділі Pro' },
  { tg: 'qa_admin_1', label: 'Тест Admin', note: 'чистий; права видайте вище' },
];

/** Кнопки «Увійти як …». compact — для жовтої смуги вгорі, коли вже відкрито тестовий акаунт. */
export function TestAccounts({ compact = false }: { compact?: boolean }) {
  const { profile, loginAsQa, qaOrigin, returnFromQa } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>, to: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      location.hash = to;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const switchTo = (tg: string) => run(() => loginAsQa(tg), href.players());

  if (compact) {
    return (
      <>
        {TEST_ROLES.filter((r) => r.tg !== profile?.telegram).map((r) => (
          <span key={r.tg}>
            {' · '}
            <button type="button" className="linklike" disabled={busy} onClick={() => switchTo(r.tg)}>
              {r.label}
            </button>
          </span>
        ))}
        {qaOrigin && (
          <>
            {' · '}
            <button type="button" className="linklike" disabled={busy} onClick={() => run(returnFromQa, href.superadmin())}>
              повернутися до @{qaOrigin}
            </button>
          </>
        )}
        {error && <span className="error small"> {error}</span>}
      </>
    );
  }

  return (
    <>
      <div className="qa-roles">
        {TEST_ROLES.map((r) => (
          <button key={r.tg} className="btn qa-role" disabled={busy} onClick={() => switchTo(r.tg)}>
            <b>{r.label}</b>
            <span className="muted small">
              @{r.tg} · {r.note}
            </span>
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
}
