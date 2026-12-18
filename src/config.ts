// Підключення до Supabase. Publishable key публічний за своєю природою: що можна робити з даними,
// визначають RLS-політики в базі. Змінні оточення (VITE_*) мають пріоритет над значеннями нижче.

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://ukqflzakelwvxioghlsg.supabase.co';
export const SUPABASE_ANON_KEY: string =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_r6Lcd4BcGiMO-1xwMqkuWg_jRNUajST';

/** Username бота для входу через Telegram (без @). Домен сайту задається боту через @BotFather → /setdomain. */
export const TELEGRAM_BOT: string = import.meta.env.VITE_TELEGRAM_BOT || 'padel_lvl_bot';
/** Числовий id того самого бота (публічний, перша частина токена) — для входу без віджета на телефоні. */
export const TELEGRAM_BOT_ID: string = import.meta.env.VITE_TELEGRAM_BOT_ID || '9153254179';
/** Sentry (помилки JavaScript у користувачів). DSN публічний: він лише приймає події, читати через нього не можна. */
export const SENTRY_DSN: string =
  import.meta.env.VITE_SENTRY_DSN ?? 'https://e3d7a5f25031025bf1d62477f91fe546@o4512624376283136.ingest.de.sentry.io/4512624381132880';
