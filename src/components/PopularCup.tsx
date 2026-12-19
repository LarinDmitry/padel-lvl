import { useEffect, useState } from 'react';
import { getPopularBadges, type PopularBadge } from '../lib/api';

// Кубок популярності: топ-1 — золото, топ-2 — срібло, топ-3 — бронза; цифра місця на чаші.
const METAL: Record<1 | 2 | 3, { light: string; base: string; dark: string; ink: string; name: string }> = {
  1: { light: '#ffe58a', base: '#f2b705', dark: '#a87400', ink: '#5a3d00', name: 'золото' },
  2: { light: '#f4f6f8', base: '#b8c2cc', dark: '#6f7c88', ink: '#2f3a44', name: 'срібло' },
  3: { light: '#f3c49a', base: '#cd7f32', dark: '#86501c', ink: '#4a2a0c', name: 'бронза' },
};

export function cupTitle(b: PopularBadge) {
  return `Топ-${b.place} популярних у категорії ${b.letter} за тиждень`;
}

export function CupIcon({ place, size = 20, title }: { place: 1 | 2 | 3; size?: number; title?: string }) {
  const m = METAL[place];
  const id = `cup-g${place}`;
  return (
    <svg className="cup-icon" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title ?? `Топ-${place}`}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.light} />
          <stop offset=".55" stopColor={m.base} />
          <stop offset="1" stopColor={m.dark} />
        </linearGradient>
      </defs>
      {/* ручки */}
      <path d="M6 4.5H3.2v1.8c0 2.6 1.7 4.4 4.2 4.8M18 4.5h2.8v1.8c0 2.6-1.7 4.4-4.2 4.8" fill="none" stroke={m.dark} strokeWidth="1.6" strokeLinecap="round" />
      {/* чаша */}
      <path d="M5.6 2.5h12.8v4.2c0 4.1-2.8 7.1-6.4 7.1S5.6 10.8 5.6 6.7Z" fill={`url(#${id})`} stroke={m.dark} strokeWidth=".9" />
      {/* ніжка й підставка */}
      <path d="M10.6 13.6h2.8l.5 3.6h-3.8Z" fill={m.base} stroke={m.dark} strokeWidth=".8" />
      <rect x="7" y="17.2" width="10" height="2.4" rx=".8" fill={`url(#${id})`} stroke={m.dark} strokeWidth=".8" />
      <rect x="5.8" y="19.6" width="12.4" height="2.2" rx=".8" fill={m.dark} />
      <text x="12" y="10.4" textAnchor="middle" fontSize="7.4" fontWeight="800" fill={m.ink}>
        {place}
      </text>
    </svg>
  );
}

/** Кубок біля імені гравця, якщо він у топ-3 своєї категорії за тиждень. */
export function PopularCup({ playerId, size = 20 }: { playerId: string; size?: number }) {
  const map = usePopularBadges();
  const b = map?.get(playerId);
  if (!b) return null;
  return (
    <a className="cup-link" href="#/popular" title={cupTitle(b)} onClick={(e) => e.stopPropagation()}>
      <CupIcon place={b.place} size={size} title={cupTitle(b)} />
    </a>
  );
}

export function usePopularBadges() {
  const [map, setMap] = useState<Map<string, PopularBadge> | null>(null);
  useEffect(() => {
    let alive = true;
    getPopularBadges().then((m) => alive && setMap(m));
    return () => {
      alive = false;
    };
  }, []);
  return map;
}
