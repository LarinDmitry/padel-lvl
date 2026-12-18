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
  /** Профиль игрока, которым владеет пользователь (саморегистрация). */
  myPlayer: Player | null;
  isPro: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loginWithTelegram: (data: TelegramAuthData) => Promise<void>;
  /** Тестовый вход (QA) в аккаунт qa_*: только суперадмин; его сессия запоминается для возврата. */
  loginAsQa: (telegram: string, name?: string) => Promise<void>;
  /** Ник суперадмина, из-под которого открыт тестовый аккаунт (null — обычный режим). */
  qaOrigin: string | null;
  /** Вернуться из тестового аккаунта в аккаунт суперадмина. */
  returnFromQa: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Ошибка входа через Telegram (после возврата с редиректа). */
  authError: string | null;
}

const AuthContext = createContext<AuthState | null>(null);

const TG_FIELDS = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash'] as const;
export const TG_RETURN_KEY = 'padel-lvl:tg-return';

// Сессия суперадмина на время работы под тестовым аккаунтом (refresh-токен хранится там же, где Supabase
// хранит саму сессию, — в localStorage этого origin). Удаляется при возврате и при выходе.
const QA_ORIGIN_KEY = 'padel-lvl:qa-origin';
interface QaOrigin {
  telegram: string;
  refresh_token: string;
}
const readOrigin = (): QaOrigin | null => {
  try {
    return JSON.parse(localStorage.getItem(QA_ORIGIN_KEY) ?? 'null');
  } catch {
    return null;
  }
};

/**
 * Возврат после входа через Telegram. Два варианта:
 * - виджет (компьютер): data-onauth выполняет строку через eval — это запрещено нашей CSP, поэтому data-auth-url:
 *   Telegram возвращает на сайт с данными в query (?tg_auth=1&id=…&hash=…);
 * - своя кнопка (телефон): переход на oauth.telegram.org/auth, Telegram возвращает с #tgAuthResult=<base64 JSON>.
 * Забираем данные и сразу убираем их из адресной строки, возвращая пользователя на страницу, откуда он входил.
 * Вызывается при загрузке модуля — до первого рендера, чтобы роутер сразу увидел правильный #/маршрут.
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [myPlayer, setMyPlayer] = useState<Player | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [qaOrigin, setQaOrigin] = useState<QaOrigin | null>(readOrigin);
  const saveOrigin = (o: QaOrigin | null) => {
    if (o) localStorage.setItem(QA_ORIGIN_KEY, JSON.stringify(o));
    else localStorage.removeItem(QA_ORIGIN_KEY);
    setQaOrigin(o);
  };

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
    const tg = pendingTelegram;
    pendingTelegram = null;
    const start = tg ? exchange('telegram-auth', { ...tg }).catch((e) => setAuthError((e as Error).message)) : Promise.resolve();
    void start.then(() => sb.auth.getSession()).then(({ data }) => loadUser(data.session).finally(() => setLoading(false)));
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => {
      void loadUser(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadUser]);

  const exchange = async (fn: string, body: Record<string, unknown>, beforeVerify?: () => Promise<void>) => {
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
    if (beforeVerify) await beforeVerify();
    const { error: otpError } = await sb.auth.verifyOtp({ token_hash: res.token_hash, type: 'magiclink' });
    if (otpError) throw new Error(otpError.message);
    if (fn === 'telegram-auth') track('login', { method: 'telegram' });
  };

  const loginWithTelegram = (data: TelegramAuthData) => exchange('telegram-auth', { ...data });

  const loginAsQa = async (telegram: string, name?: string) => {
    const sb = getSupabase();
    let origin = readOrigin();
    if (!profile?.is_superadmin) {
      // уже под тестовым аккаунтом: на время вызова возвращаем сессию суперадмина (функция проверяет его JWT)
      if (!origin) throw new Error('Тестовий вхід доступний лише суперадміністратору');
      const { data, error } = await sb.auth.refreshSession({ refresh_token: origin.refresh_token });
      if (error || !data.session) {
        saveOrigin(null);
        throw new Error('Сесія суперадміністратора завершилась — увійдіть через Telegram');
      }
      origin = { ...origin, refresh_token: data.session.refresh_token };
    }
    const keep = origin;
    await exchange('qa-login', { telegram, name }, async () => {
      // запоминаем самый свежий refresh-токен суперадмина прямо перед переключением
      const { data } = await sb.auth.getSession();
      if (data.session && (profile?.is_superadmin || keep)) {
        saveOrigin({ telegram: keep?.telegram ?? profile!.telegram, refresh_token: data.session.refresh_token });
      }
    });
  };

  const returnFromQa = async () => {
    const origin = readOrigin();
    if (!origin) return;
    const sb = getSupabase();
    await sb.auth.signOut({ scope: 'local' });
    saveOrigin(null);
    const { error } = await sb.auth.refreshSession({ refresh_token: origin.refresh_token });
    if (error) throw new Error('Сесія суперадміністратора завершилась — увійдіть через Telegram');
  };

  const logout = async () => {
    saveOrigin(null);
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
        loginAsQa,
        qaOrigin: qaOrigin?.telegram ?? null,
        returnFromQa,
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
