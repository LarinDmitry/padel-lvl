// Размытие нецензурных слов в отзывах (как спойлер в Telegram).
// Слово и шаблоны сравниваются в нижнем регистре; латиница-«двойники» и ё/і/ї/є приводятся к кириллице.
// Шаблон без «*» — «слово начинается с»; «*» — любые символы (например «*еб*»).

const FROM = 'aeopcxykmth30@ёіїєґ';
const TO = 'аеорсхукмтнзоаеииег';

export function normalizeWord(w: string): string {
  let out = '';
  for (const ch of w.toLowerCase()) {
    const i = FROM.indexOf(ch);
    out += i >= 0 ? TO[i] : ch;
  }
  return out;
}

export function compilePatterns(patterns: string[]): RegExp[] {
  return patterns
    .map((p) => normalizeWord(p.trim()))
    .filter(Boolean)
    .map((p) => {
      const body = p
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
      return new RegExp(`^${body}${p.includes('*') ? '' : '.*'}$`, 'u');
    });
}

/** Разбивает текст на куски: обычный текст и «плохие» слова. */
export function splitProfanity(text: string, rules: RegExp[]): Array<{ text: string; bad: boolean }> {
  if (!rules.length) return [{ text, bad: false }];
  const parts: Array<{ text: string; bad: boolean }> = [];
  for (const piece of text.split(/([\p{L}@0-9]+)/u)) {
    if (!piece) continue;
    const isWord = /[\p{L}]/u.test(piece);
    const bad = isWord && rules.some((r) => r.test(normalizeWord(piece)));
    parts.push({ text: piece, bad });
  }
  return parts;
}
