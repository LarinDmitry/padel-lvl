// Спільне ядро «Перевірки заявок» (DEADCODE-07): його імпортують і сторінка #/check (src/pages/CheckPage.tsx),
// і бот (/check, /lvl, вбудований режим). Лише чисті функції без залежностей — щоб працювало і у Vite, і в Deno.
// Лежить у теці bot-webhook, бо Edge Function деплоїться разом зі своїми файлами.

export type Verdict = 'ok' | 'above' | 'below' | 'unknown';

/** Шкала рівнів 1..9. */
export const LEVEL_CODES = ['D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A'];

/** Ім'я для порівняння: без регістру, ё = е, без апострофів («В'ячеслав» = «Вячеслав»). */
export const foldName = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ‘`]/g, '');

/** Слова для пошуку: лише літери, цифри, @, _ і дефіс. */
export const searchWords = (s: string) =>
  foldName(s)
    .replace(/[^\p{L}\p{N}@_\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Пошук гравця: @нік / t.me — точно за ніком; інакше кожне слово запиту — початок якогось слова в імені. */
export function searchPlayers<T extends { telegram: string; full_name: string }>(query: string, players: T[]): T[] {
  const q = query.trim();
  const nick = q.match(/(?:t\.me\/|@)([a-z0-9_]{3,})/i)?.[1]?.toLowerCase();
  if (nick) return players.filter((p) => p.telegram.toLowerCase() === nick);
  const tokens = searchWords(q);
  if (!tokens.length) return [];
  return players.filter((p) => {
    const words = searchWords(p.full_name);
    return tokens.every((t) => words.some((w) => w.startsWith(t)));
  });
}

/**
 * Список заявок → рядки із запитами гравців. Номер заявки «1.», «2)» або «3 » на початку рядка відкидаємо (CHECK-10);
 * пара — через «/», «+», «&», «;» або тире з пробілами; посилання t.me/нік → @нік. maxLines — обмеження для бота.
 */
export function parseEntries(text: string, maxLines = Infinity): string[][] {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*\d+(?:[.)]\s*|\s+)/, '').trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .map((line) =>
      line
        .replace(/(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//gi, '@')
        .split(/\s*[\/+&;]\s*|\s+[—–-]\s+/)
        .filter(Boolean)
        .slice(0, 6),
    );
}

/** Висновок для рівня гравця (або середнього пари) щодо категорії турніру 1..9. */
export function verdictOf(level: number | null, category: number): Verdict {
  if (level == null) return 'unknown';
  const r = Math.round(level);
  if (r > category) return 'above';
  if (r < category - 1) return 'below';
  return 'ok';
}

/** «C», «c+», «С-» (кирилиця), «C−» → 1..9 */
export function parseCategory(s: string): number | null {
  const t = s
    .trim()
    .toUpperCase()
    .replace(/С/g, 'C')
    .replace(/В/g, 'B')
    .replace(/А/g, 'A')
    .replace(/Д/g, 'D')
    .replace(/[−–—]/g, '-');
  const i = LEVEL_CODES.indexOf(t);
  return i < 0 ? null : i + 1;
}
