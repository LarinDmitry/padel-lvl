import { useState } from 'react';
import { TelegramLogin } from '../components/TelegramLogin';
import { activateTestPro } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

const FEATURES: Array<[string, boolean, boolean]> = [
  ['Список гравців і пошук', true, true],
  ['Рівень від системи та самооцінка', true, true],
  ['Голосування за рівень гравця', true, true],
  ['Оцінка навичок інших гравців і відгуки про них', true, true],
  ['Перевірка заявок на турнір списком', true, true],
  ['Запрошення гравця в Telegram', true, true],
  ['Позначка системи: самооцінка сильно не збігається з рівнем', true, true],
  ['Позначки адміністраторів (занижує / завищує рівень)', false, true],
  ['Рейтинги Rankedin, УПФ, Racket ID, PADO, DropBall', false, true],
  ['Хто саме й яку оцінку поставив', false, true],
  ['Голос гравця', false, true],
  ['Історія рівня гравця (графік)', false, true],
  ['Самооцінка проти оцінок інших (графік)', false, true],
  ['Радар навичок і порівняння з іншим гравцем', false, true],
  ['Читання відгуків про гравців', false, true],
];

export function ProPage() {
  const { session, profile, isPro, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      await activateTestPro();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <h1>Підписка Pro</h1>
      <p>
        Free дає основне: рівень від системи, самооцінку та голосування. Pro відкриває всі зібрані дані про гравця, щоб
        організатор турніру міг швидко перевірити заявку.
      </p>

      <table className="sources plans">
        <thead>
          <tr>
            <th>Можливість</th>
            <th>Free</th>
            <th>Pro</th>
          </tr>
        </thead>
        <tbody>
          {FEATURES.map(([name, free, pro]) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="center">{free ? '✓' : '—'}</td>
              <td className="center">{pro ? '✓' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="card pro-box">
        {!session ? (
          <>
            <p>Щоб оформити Pro, увійдіть через Telegram.</p>
            <TelegramLogin />
          </>
        ) : isPro ? (
          <p>
            ✅ У вас активний <b>Pro</b>
            {profile?.pro_until ? ` до ${fmtDate(profile.pro_until, false)}` : ''}.
          </p>
        ) : (
          <>
            <p>
              <b>Тестовий режим:</b> оплату ще не підключено, Pro активується безкоштовно на 30 днів.
            </p>
            <button className="btn btn--primary" onClick={activate} disabled={busy}>
              {busy ? 'Активую…' : 'Активувати Pro (тест)'}
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
