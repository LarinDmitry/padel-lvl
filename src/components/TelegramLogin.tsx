import { useEffect, useRef, useState } from 'react';
import { TELEGRAM_BOT } from '../config';
import { useAuth, type TelegramAuthData } from '../lib/auth';

declare global {
  interface Window {
    onTelegramAuth?: (user: TelegramAuthData) => void;
  }
}

/** Официальный Telegram Login Widget. Работает только на домене, указанном боту в @BotFather (/setdomain). */
export function TelegramLogin({ size = 'large' }: { size?: 'large' | 'medium' | 'small' }) {
  const ref = useRef<HTMLDivElement>(null);
  const { loginWithTelegram } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!TELEGRAM_BOT || !ref.current) return;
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
  }, [size, loginWithTelegram]);

  if (!TELEGRAM_BOT) {
    return <p className="hint">Вхід через Telegram ще не налаштований (потрібен бот).</p>;
  }
  return (
    <div className="tg-login">
      <div ref={ref} />
      {busy && <p className="hint">Входимо…</p>}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
