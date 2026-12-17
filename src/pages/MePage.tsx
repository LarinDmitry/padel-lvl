import { useEffect, useState } from 'react';
import { lazy, Suspense } from 'react';
const PlayerForm = lazy(() => import('../components/PlayerForm').then((m) => ({ default: m.PlayerForm })));
import { TelegramLogin } from '../components/TelegramLogin';
import { useAuth } from '../lib/auth';
import { href } from '../lib/router';

/** «Мій профіль»: вхід → саморегистрация → переход на свою карточку. */
export function MePage() {
  const { loading, session, myPlayer } = useAuth();
  const [formOpen, setFormOpen] = useState(true);

  useEffect(() => {
    if (myPlayer) location.replace(href.player(myPlayer.id));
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
      <p>Зробіть селфі, вкажіть самооцінку та запишіть голос. Після цього ви зможете голосувати за інших гравців.</p>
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
          onSaved={(p) => {
            location.hash = href.player(p.id);
          }}
        />
        </Suspense>
      )}
    </div>
  );
}
