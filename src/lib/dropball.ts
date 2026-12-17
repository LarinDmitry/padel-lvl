import type { Gender } from './types';

/** Приймає посилання https://dropball.app/player/<key> і повертає його в канонічному вигляді. */
export function normalizeDropballUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = input.trim().match(/dropball\.app\/player\/([A-Za-z0-9._-]+)/);
  return m ? `https://dropball.app/player/${m[1]}` : null;
}

/** Рейтинг УПФ на DropBall з пошуком гравця: одразу видно очки й місце. */
export function upfRankingUrl(name: string | null, gender: Gender | null): string {
  const params = new URLSearchParams();
  if (name) params.set('q', name);
  if (gender === 'f') params.set('who', 'women');
  const qs = params.toString();
  return `https://dropball.app/official/ranking${qs ? `?${qs}` : ''}`;
}
