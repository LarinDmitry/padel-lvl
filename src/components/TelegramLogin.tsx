import { useEffect, useRef, useState } from 'react';
import { TELEGRAM_BOT } from '../config';
import { useAuth, type TelegramAuthData } from '../lib/auth';

declare global {
  interface Window {
    onTelegramAuth?: (user: TelegramAuthData) => void;
  }
}

/**
 * Официальный Telegram Login Widget. Работает только на домене, указанном боту в @BotFather (/setdomain).
 * По умолчанию сначала показывается лёгкая кнопка: виджет (скрипт, iframe и cookie Telegram) грузится по клику,
 * чтобы не тормозить страницу. eager — грузить сразу (страница входа).
 */
export function TelegramLogin({ size = 'large', eager = false }: { size?: 'large' | 'medium' | 'small'; eager?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [load, setLoad] = useState(eager);
  const { loginWithTelegram } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!TELEGRAM_BOT || !ref.current || !load) return;
    window.onTelegramAuth = (user) => {
      setBusy(true);
      setError(null);
      loginWithTelegram(user)
        .catch((e) => setError((e as Error).message))
        .finally(() => setBusy(false));
    };
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', TELEGRAM_BOT);
    s.setAttribute('data-size', size);
    s.setAttribute('data-radius', '10');
    s.setAttribute('data-lang', 'uk');
    s.setAttribute('data-userpic', 'false');
    s.setAttribute('data-onauth', 'onTelegramAuth(user)');
    ref.current.innerHTML = '';
    ref.current.appendChild(s);
    // у iframe виджета нет title — добавляем для доступности
    const box = ref.current;
    const mo = new MutationObserver(() => {
      const f = box.querySelector('iframe');
      if (f && !f.title) f.title = 'Увійти через Telegram';
    });
    mo.observe(box, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [size, loginWithTelegram, load]);

  if (!TELEGRAM_BOT) {
    return <p className="hint">Вхід через Telegram ще не налаштований (потрібен бот).</p>;
  }
  return (
    <div className="tg-login">
      {!load && (
        <button type="button" className={`tg-facade tg-facade--${size}`} onClick={() => setLoad(true)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path fill="currentColor" d="M9.8 15.2 9.6 19c.4 0 .6-.2.8-.4l2-1.9 4.1 3c.8.4 1.3.2 1.5-.7l2.7-12.8c.3-1.1-.4-1.6-1.2-1.3L3.7 10.6c-1.1.4-1.1 1.1-.2 1.4l4.1 1.3 9.6-6c.5-.3.9-.1.5.2" />
          </svg>
          Увійти через Telegram
        </button>
      )}
      {load && !eager && <p className="hint small">Натисніть кнопку Telegram нижче.</p>}
      <div ref={ref} />
      {busy && <p className="hint">Входимо…</p>}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
