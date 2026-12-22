import { getSupabase } from './supabase';
import type { Route } from './router';

// Власна аналітика без cookie: випадковий id браузера в localStorage + назва події.
// Роль (гість / Free / Pro / адмін) сервер визначає сам за токеном. Помилки мовчки ігноруються.

const SID_KEY = 'padel-lvl:sid';

function sid(): string {
  try {
    let v = localStorage.getItem(SID_KEY);
    if (!v || !/^[A-Za-z0-9_-]{8,40}$/.test(v)) {
      const bytes = crypto.getRandomValues(new Uint8Array(12));
      v = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
      localStorage.setItem(SID_KEY, v);
    }
    return v;
  } catch {
    return 'nostorage00';
  }
}

export type EventName =
  | 'page_view'
  | 'pro_cta' // клік на будь-яке посилання на сторінку Pro
  | 'pay_start' // натиснули «Оплатити» на сторінці Pro
  | 'login' // успішний вхід через Telegram
  | 'invite_open' // прийшли за посиланням-запрошенням
  | 'invite_share' // скопіювали запрошення
  | 'check_run' // перевірили список заявок
  | 'skills_compare' // порівняли навички з іншим гравцем
  | 'search' // шукали гравця в списку
  | 'card_open' // відкрили вікно картки гравця
  | 'card_save' // зберегли (оновили) картку
  | 'card_view' // відкрили чужу/свою картку на весь екран
  | 'card_share' // поділилися карткою ({ch, format}) — #9
  | 'rate_request_share' // поділилися проханням оцінити ({via})
  | 'rate_request_open' // відкрили посилання-прохання
  | 'rate_request_login' // увійшли з посилання-прохання
  | 'rate_request_profile_created' // створили профіль, прийшовши за проханням
  | 'rate_request_vote' // оцінили за проханням ({what: level|skills})
  | 'popular_open' // відкрили «Популярні» / перемкнули вкладку ({category, period, gender})
  | 'partner_search' // підібрали партнерів ({pro, found})
  | 'rerate_open'; // відкрили профіль з нагадування бота про переоцінку (#11)

export function track(name: EventName, props?: Record<string, string | number | boolean | null>) {
  if (typeof window === 'undefined') return;
  void getSupabase()
    .rpc('track', { p_sid: sid(), p_name: name, p_path: location.hash.slice(0, 200) || '#/', p_props: props ?? null })
    .then(
      () => undefined,
      () => undefined,
    );
}

let lastView = '';
let lastRoute: Route['name'] | null = null;

/** Перегляд сторінки: одна подія на зміну маршруту (повторний рендер тієї самої адреси не рахується). */
export function trackPageView(route: Route) {
  const key = route.name === 'player' ? `player:${route.id}` : route.name;
  if (key === lastView) return;
  lastView = key;
  const props: Record<string, string | null> = { route: route.name, from: lastRoute };
  // перехід з повідомлення бота: ?from=tg, з прогнозу матчу — ?from=match, з картки — ?from=card (прибираємо з адреси після першого перегляду)
  const fromParam = new URLSearchParams(location.search).get('from');
  // з поділеної картки: ?from=card&ch=tg|wa|story|… — з якої мережі прийшли (#9)
  if (!lastRoute && (fromParam === 'tg' || fromParam === 'match' || fromParam === 'card')) {
    props.from = fromParam;
    const ch = new URLSearchParams(location.search).get('ch');
    if (fromParam === 'card' && ch && /^[a-z_]{1,12}$/.test(ch)) props.ch = ch;
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (route.name === 'player') props.player = route.id;
  lastRoute = route.name;
  track('page_view', props);
}

/** Один слухач на весь сайт: будь-який клік на посилання #/pro — це «інтерес до Pro», із зазначенням, звідки. */
export function installProClickTracking() {
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a) return;
      const h = a.getAttribute('href');
      if (h !== '#/pro') return;
      const from = a.getAttribute('data-from') ?? (a.closest('.topbar') ? 'menu' : (lastRoute ?? 'unknown'));
      track('pro_cta', { from });
    },
    { capture: true },
  );
}
