import { useEffect, useState } from 'react';

// Hash-роутинг: GitHub Pages не умеет отдавать index.html на произвольные пути.
export type Route =
  | { name: 'players' }
  | { name: 'player'; id: string }
  | { name: 'levels' }
  | { name: 'about' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [head, arg] = path.split('/');
  if (head === 'player' && arg) return { name: 'player', id: decodeURIComponent(arg) };
  if (head === 'levels') return { name: 'levels' };
  if (head === 'about') return { name: 'about' };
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

export const href = {
  players: () => '#/',
  player: (id: string) => `#/player/${encodeURIComponent(id)}`,
  levels: () => '#/levels',
  about: () => '#/about',
};
