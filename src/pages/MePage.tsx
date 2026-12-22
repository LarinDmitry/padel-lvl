import { useEffect, useState } from 'react';
import { lazy, Suspense } from 'react';
const PlayerForm = lazy(() => import('../components/PlayerForm').then((m) => ({ default: m.PlayerForm })));
import { TelegramLogin } from '../components/TelegramLogin';
import { useAuth } from '../lib/auth';
import { track } from '../lib/analytics';
import { href, RATE_RETURN_KEY } from '../lib/router';

/**
 * Після створення профілю: назад до гравця, який просив оцінку, або на свою сторінку.
 * Викликається двічі (оновлення сесії й onSaved форми) — ціль обчислюємо один раз.
 */
let afterProfileTarget: string | null = null;
function goAfterProfile(ownId: string, replace: boolean) {
  if (!afterProfileTarget) {
    // «id|час»: повертаємо до оцінки, лише якщо профіль створюють одразу (до 30 хв), а не колись потім (RATEREQ-09)
    const [backId, at] = (sessionStorage.getItem(RATE_RETURN_KEY) ?? '').split('|');
    sessionStorage.removeItem(RATE_RETURN_KEY);
    const back = backId && Date.now() - Number(at || 0) < 30 * 60_000 ? backId : null;
    if (back && back !== ownId) track('rate_request_profile_created');
    afterProfileTarget = back && back !== ownId ? href.rate(back) : href.player(ownId);
    setTimeout(() => (afterProfileTarget = null), 5000);
  }
  if (replace) location.replace(afterProfileTarget);
  else location.hash = afterProfileTarget;
}

/** «Мій профіль»: вхід → саморегистрация → переход на свою карточку. */
export function MePage() {
  const { loading, session, myPlayer } = useAuth();
  const [formOpen, setFormOpen] = useState(true);

  useEffect(() => {
    if (myPlayer) goAfterProfile(myPlayer.id, true);
  }, [myPlayer]);

  if (loading) return <p className="muted page">Завантаження…</p>;

  if (!session) {
    return (
      <div className="page narrow">
        <h1>Мій профіль</h1>
        <p>Увійдіть через Telegram. Ваш @username стане підтвердженим ідентифікатором гравця в Padel LVL.</p>
        <TelegramLogin eager />
      </div>
    );
  }

  if (myPlayer) return null;

  return (
    <div className="page narrow">
      <h1>Реєстрація гравця</h1>
      <p>Зробіть селфі, вкажіть самооцінку та запишіть голос. Після цього ви зможете оцінювати інших гравців.</p>
      {!formOpen && (
        <button className="btn btn--primary" onClick={() => setFormOpen(true)}>
          Заповнити профіль
        </button>
      )}
      {formOpen && (
        <Suspense fallback={null}>
        <PlayerForm
          self
          onClose={() => setFormOpen(false)}
          onSaved={(p) => goAfterProfile(p.id, false)}
        />
        </Suspense>
      )}
    </div>
  );
}
