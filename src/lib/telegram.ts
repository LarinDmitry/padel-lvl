import { invokeProxy } from './proxy';

/** Приводит «@Name», «t.me/Name», «https://t.me/Name» к «name». */
export function normalizeTelegram(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim();
  s = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?(t|telegram)\.me\//i, '');
  s = s.replace(/^@/, '').split(/[/?#]/)[0];
  s = s.toLowerCase();
  return /^[a-z0-9_]{4,32}$/.test(s) ? s : null;
}

export function telegramUrl(username: string): string {
  return `https://t.me/${username}`;
}

/**
 * Пытается получить аватар из Telegram (работает, только если фото в профиле открыто).
 * 1) через нашу Edge Function (если Supabase подключён и функция задеплоена);
 * 2) через публичный сервис unavatar.io (бесплатный лимит запросов в день).
 */
export async function fetchTelegramAvatar(username: string): Promise<Blob | null> {
  const fromProxy = await invokeProxy<Blob>({ source: 'telegram', username }).catch(() => null);
  if (fromProxy instanceof Blob && fromProxy.type.startsWith('image/')) return fromProxy;

  try {
    const res = await fetch(`https://unavatar.io/telegram/${encodeURIComponent(username)}?fallback=false`);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith('image/') && blob.size > 500 ? blob : null;
  } catch {
    return null;
  }
}
