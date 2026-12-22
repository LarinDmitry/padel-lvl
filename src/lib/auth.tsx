import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { track } from './analytics';
import type { Session } from '@supabase/supabase-js';
import { getMyPlayer, getProfile } from './api';
import { getSupabase } from './supabase';
import { isProActive, type Player, type Profile } from './types';

export interface TelegramAuthData {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  /** Профіль гравця, яким володіє користувач (самореєстрація). */
  myPlayer: Player | null;
  isPro: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loginWithTelegram: (data: TelegramAuthData) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Помилка входу через Telegram (після повернення з редиректу). */
  authError: string | null;
}

const AuthContext = createContext<AuthState | null>(null);

const TG_FIELDS = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash'] as const;
export const TG_RETURN_KEY = 'padel-lvl:tg-return';

/**
 * Повернення після входу через Telegram. Два варіанти:
 * - віджет (комп'ютер): data-onauth виконує рядок через eval — це заборонено нашою CSP, тому data-auth-url:
 *   Telegram повертає на сайт з даними в query (?tg_auth=1&id=…&hash=…);
 * - своя кнопка (телефон): перехід на oauth.telegram.org/auth, Telegram повертає з #tgAuthResult=<base64 JSON>.
 * Забираємо дані й одразу прибираємо їх з адресного рядка, повертаючи користувача на сторінку, звідки він входив.
 * Викликається під час завантаження модуля — до першого рендера, щоб роутер одразу побачив правильний #/маршрут.
 */
function takeTelegramRedirect(): TelegramAuthData | null {
  const q = new URLSearchParams(location.search);
  const hashMatch = location.hash.match(/[#?&]tgAuthResult=([A-Za-z0-9\-_=]*)$/);
  if (!q.has('tg_auth') && !hashMatch) return null;
  const back = sessionStorage.getItem(TG_RETURN_KEY) ?? '';
  sessionStorage.removeItem(TG_RETURN_KEY);
  history.replaceState(null, '', location.pathname + (back.startsWith('#/') ? back : ''));

  let raw: Record<string, unknown> = {};
  if (hashMatch) {
    try {
      let b64 = hashMatch[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      raw = JSON.parse(json);
    } catch {
      return null;
    }
  } else {
    for (const k of TG_FIELDS) if (q.get(k) != null) raw[k] = q.get(k);
  }
  if (!raw.hash || !raw.id || !raw.auth_date) return null;
  const data: Record<string, string | number> = {};
  for (const k of TG_FIELDS) {
    const v = raw[k];
    if (v != null) data[k] = k === 'id' || k === 'auth_date' ? Number(v) : String(v);
  }
  return data as unknown as TelegramAuthData;
}
let pendingTelegram: TelegramAuthData | null = typeof window === 'undefined' ? null : takeTelegramRedirect();

/**
 * Профіль не завантажився — можливо, сесія недійсна (наприклад, після зміни ключів JWT у Supabase), хоча строк ще не минув.
 * Питаємо сервер авторизації: якщо токен відхилено — пробуємо оновити сесію, а не вийде — виходимо локально,
 * і сайт показує гостьовий режим із кнопкою входу. Збій мережі сесію не чіпає. Для кожного токена — один раз.
 */
const recovered = new Set<string>();
async function recoverSession(s: Session): Promise<void> {
  if (recovered.has(s.access_token)) return;
  recovered.add(s.access_token);
  const sb = getSupabase();
  const { error } = await sb.auth.getUser(s.access_token);
  const status = (error as { status?: number } | null)?.status;
  if (!error || (status !== 401 && status !== 403)) return;
  const { error: refreshError } = await sb.auth.refreshSession();
  if (refreshError) await sb.auth.signOut({ scope: 'local' });
  // сторінки вже показали помилку зі старим токеном — перезавантажуємо з чистим станом
  location.reload();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [myPlayer, setMyPlayer] = useState<Player | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadUser = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setProfile(null);
      setMyPlayer(null);
      return;
    }
    let failed = false;
    const soft = <T,>(p: Promise<T>) =>
      p.catch(() => {
        failed = true;
        return null;
      });
    const [p, mp] = await Promise.all([soft(getProfile(s.user.id)), soft(getMyPlayer(s.user.id))]);
    setProfile(p);
    setMyPlayer(mp);
    if (failed) setTimeout(() => void recoverSession(s), 0);
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    const tg = pendingTelegram;
    pendingTelegram = null;
    const start = tg ? exchange('telegram-auth', { ...tg }).catch((e) => setAuthError((e as Error).message)) : Promise.resolve();
    void start.then(() => sb.auth.getSession()).then(({ data }) => loadUser(data.session).finally(() => setLoading(false)));
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => {
      void loadUser(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadUser]);

  const exchange = async (fn: string, body: Record<string, unknown>) => {
    const sb = getSupabase();
    const { data: res, error } = await sb.functions.invoke(fn, { body });
    if (error) {
      let msg = 'Не вдалося увійти';
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error) msg = body.error;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    const { error: otpError } = await sb.auth.verifyOtp({ token_hash: res.token_hash, type: 'magiclink' });
    if (otpError) throw new Error(otpError.message);
    if (fn === 'telegram-auth') track('login', { method: 'telegram' });
  };

  const loginWithTelegram = (data: TelegramAuthData) => exchange('telegram-auth', { ...data });

  const logout = async () => {
    await getSupabase().auth.signOut({ scope: 'local' });
  };

  const refresh = async () => {
    const { data } = await getSupabase().auth.getSession();
    await loadUser(data.session);
  };

  return (
    <AuthContext.Provider
      value={{
        loading,
        session,
        profile,
        myPlayer,
        isPro: isProActive(profile),
        isAdmin: !!profile?.is_admin,
        isSuperAdmin: !!profile?.is_superadmin,
        loginWithTelegram,
        logout,
        refresh,
        authError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
