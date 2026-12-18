import { getSupabase } from './supabase';
import type { Route } from './router';

// Своя аналитика без cookie: случайный id браузера в localStorage + имя события.
// Роль (гость / Free / Pro / админ) сервер определяет сам по токену. Ошибки молча игнорируются.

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
  | 'pro_cta' // клик по любой ссылке на страницу Pro
  | 'pay_start' // нажали «Оплатить» на странице Pro
  | 'login' // успешный вход через Telegram
  | 'invite_open' // пришли по ссылке-приглашению
  | 'invite_share' // скопировали приглашение
  | 'check_run' // проверили список заявок
  | 'skills_compare' // сравнили навыки с другим игроком
  | 'search'; // искали игрока в списке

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

/** Просмотр страницы: одно событие на смену маршрута (повторный рендер того же адреса не считается). */
export function trackPageView(route: Route) {
  const key = route.name === 'player' ? `player:${route.id}` : route.name;
  if (key === lastView) return;
  lastView = key;
  const props: Record<string, string | null> = { route: route.name, from: lastRoute };
  if (route.name === 'player') props.player = route.id;
  lastRoute = route.name;
  track('page_view', props);
}

/** Один слушатель на весь сайт: любой клик по ссылке на #/pro — это «интерес к Pro», с указанием, откуда. */
export function installProClickTracking() {
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a) return;
      const h = a.getAttribute('href');
      if (h !== '#/pro') return;
      const from = a.closest('.topbar') ? 'menu' : (lastRoute ?? 'unknown');
      track('pro_cta', { from });
    },
    { capture: true },
  );
}
