// Розмиття нецензурних слів у відгуках (як спойлер у Telegram).
// Слово й шаблони порівнюються в нижньому регістрі; латиниця-«двійники» та ё/і/ї/є зводяться до кирилиці.
// Шаблон без «*» — «слово починається з»; «*» — будь-які символи (наприклад «*еб*»).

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

/** Те саме розбиття, але «погані» слова вже знайдені базою (public.bad_tokens). */
export function splitWords(text: string, bad: Set<string>): Array<{ text: string; bad: boolean }> {
  if (!bad.size) return [{ text, bad: false }];
  return text
    .split(/([\p{L}@0-9]+)/u)
    .filter(Boolean)
    .map((piece) => ({ text: piece, bad: bad.has(piece) }));
}

/** Розбиває текст на шматки: звичайний текст і «погані» слова. */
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
