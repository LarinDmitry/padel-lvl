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
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [myPlayer, setMyPlayer] = useState<Player | null>(null);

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
    sb.auth.getSession().then(({ data }) => loadUser(data.session).finally(() => setLoading(false)));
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
