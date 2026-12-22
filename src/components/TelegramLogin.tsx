import { useEffect, useRef, useState } from 'react';
import { TELEGRAM_BOT, TELEGRAM_BOT_ID } from '../config';
import { TG_RETURN_KEY, useAuth } from '../lib/auth';

/** Телефон: віджет Telegram — крихітний iframe, який обрізає кнопку. Там входимо своєю кнопкою через перехід. */
const isTouchDevice = () =>
  typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 640);

/** Перехід на сторінку входу Telegram; назад він поверне з #tgAuthResult=… (розбирає AuthProvider). */
function redirectToTelegram() {
  sessionStorage.setItem(TG_RETURN_KEY, location.hash);
  const origin = location.origin;
  const url =
    'https://oauth.telegram.org/auth?bot_id=' + encodeURIComponent(TELEGRAM_BOT_ID) +
    '&origin=' + encodeURIComponent(origin) +
    '&request_access=write&lang=uk' +
    '&return_to=' + encodeURIComponent(origin + location.pathname);
  location.assign(url);
}

/**
 * Офіційний Telegram Login Widget (комп'ютер) або своя кнопка з переходом (телефон). Працює лише на домені, вказаному боту в @BotFather (/setdomain).
 * За замовчуванням спершу показується легка кнопка: віджет (скрипт, iframe і cookie Telegram) вантажиться по кліку,
 * щоб не гальмувати сторінку. eager — вантажити одразу (сторінка входу).
 */
export function TelegramLogin({ size = 'large', eager = false }: { size?: 'large' | 'medium' | 'small'; eager?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Кнопка в банері чи картці (не eager) — одразу перехід на сторінку входу Telegram і на комп'ютері:
  // раніше вона лише довантажувала віджет, і треба було натиснути ще одну, іншу на вигляд кнопку (GUEST-UI-13).
  const [redirect] = useState(() => !eager || isTouchDevice());
  const [load, setLoad] = useState(eager && !redirect);
  const { authError } = useAuth();

  useEffect(() => {
    if (!TELEGRAM_BOT || !ref.current || !load) return;
    // після входу Telegram поверне сюди з даними в query; запам'ятовуємо, на якій сторінці був користувач
    sessionStorage.setItem(TG_RETURN_KEY, location.hash);
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', TELEGRAM_BOT);
    s.setAttribute('data-size', size);
    s.setAttribute('data-radius', '10');
    s.setAttribute('data-lang', 'uk');
    s.setAttribute('data-userpic', 'false');
    s.setAttribute('data-auth-url', `${location.origin}${location.pathname}?tg_auth=1`);
    ref.current.innerHTML = '';
    ref.current.appendChild(s);
    // в iframe віджета немає title — додаємо для доступності
    const box = ref.current;
    const mo = new MutationObserver(() => {
      const f = box.querySelector('iframe');
      if (f && !f.title) f.title = 'Увійти через Telegram';
    });
    mo.observe(box, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [size, load]);

  if (!TELEGRAM_BOT) {
    return <p className="hint">Вхід через Telegram ще не налаштований (потрібен бот).</p>;
  }
  return (
    <div className="tg-login">
      {!load && (
        <button
          type="button"
          className={`tg-facade tg-facade--${redirect ? 'large' : size}`}
          onClick={() => (redirect ? redirectToTelegram() : setLoad(true))}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path fill="currentColor" d="M9.8 15.2 9.6 19c.4 0 .6-.2.8-.4l2-1.9 4.1 3c.8.4 1.3.2 1.5-.7l2.7-12.8c.3-1.1-.4-1.6-1.2-1.3L3.7 10.6c-1.1.4-1.1 1.1-.2 1.4l4.1 1.3 9.6-6c.5-.3.9-.1.5.2" />
          </svg>
          Увійти через Telegram
        </button>
      )}
      <div ref={ref} />
      {authError && <p className="error small">{authError}</p>}
    </div>
  );
}
