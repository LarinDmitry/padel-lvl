// Ім'я гравця — «Прізвище Ім'я»: рівно два слова з літер (дефіс і апостроф усередині слова дозволені).
// Те саме правило перевіряє база (міграція 024).

const WORD = "\\p{L}+(?:['’ʼ-]\\p{L}+)*";
const FULL_NAME_RE = new RegExp(`^${WORD} ${WORD}$`, 'u');

/**
 * Для пошуку: малими, без апострофів (' ’ ʼ ‘ `), ё → е — «В'ячеслав», «Вʼячеслав», «В’ячеслав» і «Вячеслав» однакові.
 * У базі те саме робить колонка players.name_fold (міграція 045).
 */
// одне правило з пошуком у «Перевірці заявок» і в боті
export { foldName } from '../../supabase/functions/bot-webhook/check-core';

/** Найдовше ім'я, яке приймає база (міграція 001). */
export const FULL_NAME_MAX = 120;

/**
 * Прибирає пробіли на початку й у кінці та зайві пробіли між словами; «й», вставлене як «и» + знак (NFD, з macOS чи PDF),
 * зводить до звичайного (NFC) — інакше перевірка імені його не приймала (PROFILE-NEW-11).
 */
export const normalizeName = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');

/** Чи має ім'я вигляд «Прізвище Ім'я». */
export const isValidFullName = (s: string) => FULL_NAME_RE.test(normalizeName(s));

/** Пояснення, що не так з ім'ям, або null. Кирилиця й латиниця в одному слові — підміна літер, «Т Н» — не ім'я (PROFILE-NEW-08/11). */
export function fullNameProblem(s: string): string | null {
  const n = normalizeName(s);
  if (n.length > FULL_NAME_MAX) return `Ім'я задовге — до ${FULL_NAME_MAX} символів`;
  if (!isValidFullName(n)) return FULL_NAME_HINT;
  const words = n.split(' ');
  if (words.some((w) => /\p{Script=Cyrillic}/u.test(w) && /\p{Script=Latin}/u.test(w)))
    return 'У слові змішані українські й латинські літери — перевірте, чи не вставлена латинська буква замість схожої української';
  if (words.some((w) => w.replace(/['’ʼ-]/g, '').length < 2)) return "Вкажіть прізвище та ім'я повністю, а не ініціали";
  return null;
}

export const FULL_NAME_HINT = "Вкажіть прізвище та ім'я через пробіл, напр. «Петренко Іван»";

/** Ім'я з Telegram приходить як «Ім'я Прізвище»: для підказки у формі міняємо слова місцями. */
export function surnameFirst(telegramName: string): string {
  const n = normalizeName(telegramName);
  if (!isValidFullName(n)) return n;
  const [first, last] = n.split(' ');
  return `${last} ${first}`;
}
