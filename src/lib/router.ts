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
  | { name: 'about' };

/** Обрізане посилання («%E0%A4%A») не має валити сайт (GUEST-F-02): тоді лишаємо як є — сторінка скаже «не знайдено». */
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [head, arg, arg2] = path.split('/');
  if (head === 'player' && arg) return { name: 'player', id: decode(arg) };
  // повернення зі сторінки оплати: #/pro/order/<id>
  if (head === 'pro' && arg === 'order' && arg2) return { name: 'pro', order: decode(arg2) };
  if (head === 'me' || head === 'levels' || head === 'pro' || head === 'superadmin' || head === 'moderation' || head === 'check' || head === 'popular' || head === 'partners' || head === 'about') return { name: head };
  return { name: 'players' };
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
