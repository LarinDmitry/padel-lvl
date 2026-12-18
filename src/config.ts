// Подключение к Supabase. Publishable key публичный по своей природе: что можно делать с данными,
// определяют RLS-политики в базе. Переменные окружения (VITE_*) имеют приоритет над значениями ниже.

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://ukqflzakelwvxioghlsg.supabase.co';
export const SUPABASE_ANON_KEY: string =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_r6Lcd4BcGiMO-1xwMqkuWg_jRNUajST';

/** Username бота для входа через Telegram (без @). Домен сайта задаётся боту через @BotFather → /setdomain. */
export const TELEGRAM_BOT: string = import.meta.env.VITE_TELEGRAM_BOT || 'padel_lvl_bot';
/** Числовой id того же бота (публичный, первая часть токена) — для входа без виджета на телефоне. */
export const TELEGRAM_BOT_ID: string = import.meta.env.VITE_TELEGRAM_BOT_ID || '9153254179';
