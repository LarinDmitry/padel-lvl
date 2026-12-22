import { useEffect, useState } from 'react';

// Hash-роутинг: GitHub Pages не вміє віддавати index.html на довільні шляхи.
export type Route =
  | { name: 'players' }
  | { name: 'player'; id: string }
  | { name: 'me' }
  | { name: 'levels' }
  | { name: 'pro'; order?: string }
  | { name: 'superadmin' }
  | { name: 'moderation' }
  | { name: 'check' }
  | { name: 'popular' }
  | { name: 'partners' }
  | { name: 'about' }
  | { name: 'notfound' };

/** Назви вкладок браузера по сторінках (TEXTS-18); сторінка гравця ставить ім'я сама. */
export const SITE_TITLE = 'Padel LVL — рівні гравців у падел';
export const ROUTE_TITLE: Record<Route['name'], string> = {
  players: SITE_TITLE,
  player: SITE_TITLE,
  me: 'Мій профіль · Padel LVL',
  levels: 'Рівні D…A · Padel LVL',
  pro: 'Pro · Padel LVL',
  superadmin: 'Суперадмін · Padel LVL',
  moderation: 'Модерація · Padel LVL',
  check: 'Перевірка заявок · Padel LVL',
  popular: 'Популярні · Padel LVL',
  partners: 'Партнери · Padel LVL',
  about: 'Про сайт · Padel LVL',
  notfound: 'Сторінку не знайдено · Padel LVL',
};

/** Обрізане посилання («%E0%A4%A») не має валити сайт (GUEST-F-02): тоді лишаємо як є — сторінка скаже «не знайдено». */
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split('?')[0];
  const [head, arg, arg2] = path.split('/');
  if (head === '' || head === 'players') return { name: 'players' };
  if (head === 'player' && arg) return { name: 'player', id: decode(arg) };
  // повернення зі сторінки оплати: #/pro/order/<id>
  if (head === 'pro' && arg === 'order' && arg2) return { name: 'pro', order: decode(arg2) };
  if (head === 'me' || head === 'levels' || head === 'pro' || head === 'superadmin' || head === 'moderation' || head === 'check' || head === 'popular' || head === 'partners' || head === 'about') return { name: head };
  // невідома або обрізана адреса — «Сторінку не знайдено», а не мовчки список гравців (GUEST-F-04)
  return { name: 'notfound' };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

/** Куди повернути після створення профілю: гравець, який просив оцінку (ідея 6). */
export const RATE_RETURN_KEY = 'padel-lvl:rate-return';

export const href = {
  players: () => '#/',
  player: (id: string) => `#/player/${encodeURIComponent(id)}`,
  invite: (id: string) => `#/player/${encodeURIComponent(id)}/invite`,
  /** прохання оцінити (ідея 6) */
  rate: (id: string) => `#/player/${encodeURIComponent(id)}/rate`,
  me: () => '#/me',
  levels: () => '#/levels',
  pro: () => '#/pro',
  superadmin: () => '#/superadmin',
  moderation: () => '#/moderation',
  check: () => '#/check',
  popular: () => '#/popular',
  partners: () => '#/partners',
  about: () => '#/about',
};
