import { invokeProxy } from './proxy';

/** Принимает ссылку вида https://dropball.app/player/<key> и возвращает её в каноническом виде. */
export function normalizeDropballUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = input.trim().match(/dropball\.app\/player\/([A-Za-z0-9._-]+)/);
  return m ? `https://dropball.app/player/${m[1]}` : null;
}

export interface DropballData {
  rating: number | null;
  level: string | null;
}

/** Рейтинг DropBall публичен, но без CORS, поэтому идёт через Edge Function. */
export async function fetchDropball(url: string): Promise<DropballData> {
  return invokeProxy<DropballData>({ source: 'dropball', url });
}
