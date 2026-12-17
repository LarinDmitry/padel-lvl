// Вызов Supabase Edge Function «ext-proxy»: она забирает данные с сайтов, которые не дают CORS
// (DropBall, страницы t.me). В демо-режиме или без задеплоенной функции возвращает ошибку.
import { IS_DEMO } from '../config';
import { getSupabase } from './supabase';

export type ProxyRequest =
  | { source: 'telegram'; username: string }
  | { source: 'dropball'; url: string };

export async function invokeProxy<T>(body: ProxyRequest): Promise<T> {
  if (IS_DEMO) throw new Error('Прокси доступен только с подключённым Supabase');
  const { data, error } = await getSupabase().functions.invoke('ext-proxy', { body });
  if (error) throw error;
  return data as T;
}
