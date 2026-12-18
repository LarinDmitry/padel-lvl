/** Приводить «@Name», «t.me/Name», «https://t.me/Name» до «name». */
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
