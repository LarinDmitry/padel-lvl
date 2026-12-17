import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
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
  /** Профиль игрока, которым владеет пользователь (саморегистрация). */
  myPlayer: Player | null;
  isPro: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loginWithTelegram: (data: TelegramAuthData) => Promise<void>;
  /** Тестовый вход (QA) в аккаунт qa_*; работает, пока суперадмин открыл окно. */
  loginAsQa: (telegram: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Ошибка входа через Telegram (после возврата с редиректа). */
  authError: string | null;
}

const AuthContext = createContext<AuthState | null>(null);

const TG_FIELDS = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash'] as const;
export const TG_RETURN_KEY = 'padel-lvl:tg-return';

/**
 * Виджет Telegram с data-onauth выполняет строку через eval — это запрещено нашей CSP.
 * Поэтому используем data-auth-url: Telegram возвращает на сайт с данными в query (?tg_auth=1&id=…&hash=…).
 * Забираем их и сразу убираем из адресной строки, возвращая пользователя на страницу, откуда он входил.
 */
function takeTelegramRedirect(): TelegramAuthData | null {
  const q = new URLSearchParams(location.search);
  if (!q.has('tg_auth')) return null;
  const back = sessionStorage.getItem(TG_RETURN_KEY) ?? '';
  sessionStorage.removeItem(TG_RETURN_KEY);
  history.replaceState(null, '', location.pathname + (back.startsWith('#/') ? back : ''));
  if (!q.get('hash') || !q.get('id') || !q.get('auth_date')) return null;
  const data: Record<string, string | number> = {};
  for (const k of TG_FIELDS) {
    const v = q.get(k);
    if (v != null) data[k] = k === 'id' || k === 'auth_date' ? Number(v) : v;
  }
  return data as unknown as TelegramAuthData;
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
    const [p, mp] = await Promise.all([getProfile(s.user.id).catch(() => null), getMyPlayer(s.user.id).catch(() => null)]);
    setProfile(p);
    setMyPlayer(mp);
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    const tg = takeTelegramRedirect();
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
  };

  const loginWithTelegram = (data: TelegramAuthData) => exchange('telegram-auth', { ...data });

  const loginAsQa = async (telegram: string, name?: string) => {
    await getSupabase().auth.signOut();
    await exchange('qa-login', { telegram, name });
  };

  const logout = async () => {
    await getSupabase().auth.signOut();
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
        loginAsQa,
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
