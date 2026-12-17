// Подключение к Supabase. Anon key публичный по своей природе (доступ ограничивают RLS-политики),
// поэтому его можно хранить в репозитории или в переменных GitHub (Settings → Variables).
// Если ничего не задано, сайт работает в демо-режиме: данные лежат в localStorage браузера.

const FALLBACK_SUPABASE_URL = 'https://ukqflzakelwvxioghlsg.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_r6Lcd4BcGiMO-1xwMqkuWg_jRNUajST';

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || FALLBACK_SUPABASE_URL;
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY;

export const IS_DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;

/** ID Федерации падела Украины в Rankedin: из её рейтинга берутся очки УПФ. */
export const UPF_ORGANISATION_ID = 3551;
