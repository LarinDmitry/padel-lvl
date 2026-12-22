import { useEffect } from 'react';
import { href } from '../lib/router';

/** Мережева помилка (немає інтернету, сервер недоступний) — на відміну від помилки самої бази. */
export const isNetworkError = (msg: string) => /failed to fetch|networkerror|load failed|network request failed/i.test(msg);

/**
 * Дані сторінки не завантажилися (запит до бази впав) — зрозуміле повідомлення й кнопка «Оновити сторінку»
 * замість технічного тексту. Щойно мережа повертається, сторінка оновлюється сама.
 * (ErrorBoundary ловить лише падіння під час рендера, а не невдалі запити — тому окремий компонент у тому ж дусі.)
 */
export function LoadError({ error, what, back = false }: { error: string; what: string; back?: boolean }) {
  const offline = (typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkError(error);
  useEffect(() => {
    const again = () => location.reload();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, []);
  return (
    <div className="load-error stack">
      {back && (
        <p>
          <a href={href.players()}>← Усі гравці</a>
        </p>
      )}
      <p>
        <b>{offline ? "Немає з'єднання з сервером." : `Не вдалося завантажити ${what}.`}</b>{' '}
        {offline ? 'Перевірте інтернет — сторінка оновиться сама, щойно зʼєднання повернеться.' : 'Спробуйте ще раз — зазвичай це тимчасово.'}
      </p>
      <p>
        <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
          Оновити сторінку
        </button>
      </p>
      {!offline && <p className="muted small">Технічна деталь: {error}</p>}
    </div>
  );
}
