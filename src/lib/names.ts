// Ім'я гравця — «Прізвище Ім'я»: рівно два слова з літер (дефіс і апостроф усередині слова дозволені).
// Те саме правило перевіряє база (міграція 024).

const WORD = "\\p{L}+(?:['’ʼ-]\\p{L}+)*";
const FULL_NAME_RE = new RegExp(`^${WORD} ${WORD}$`, 'u');

/**
 * Для пошуку: малими, без апострофів (' ’ ʼ ‘ `), ё → е — «В'ячеслав», «Вʼячеслав», «В’ячеслав» і «Вячеслав» однакові.
 * У базі те саме робить колонка players.name_fold (міграція 045).
 */
export const foldName = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ‘`]/g, '');

/** Прибирає пробіли на початку й у кінці та зайві пробіли між словами. */
export const normalizeName = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Чи має ім'я вигляд «Прізвище Ім'я». */
export const isValidFullName = (s: string) => FULL_NAME_RE.test(normalizeName(s));

export const FULL_NAME_HINT = "Вкажіть прізвище та ім'я через пробіл, напр. «Петренко Іван»";

/** Ім'я з Telegram приходить як «Ім'я Прізвище»: для підказки у формі міняємо слова місцями. */
export function surnameFirst(telegramName: string): string {
  const n = normalizeName(telegramName);
  if (!isValidFullName(n)) return n;
  const [first, last] = n.split(' ');
  return `${last} ${first}`;
}
