import { lazy, Suspense, useEffect } from 'react';
import { Avatar } from './components/Avatar';
import { TestAccounts } from './components/TestAccounts';
import { trackPageView } from './lib/analytics';
import { useAuth } from './lib/auth';
import { setSentryRole } from './lib/sentry';
import { href, useRoute } from './lib/router';
import { PlayersPage } from './pages/PlayersPage';

// Головна (список) — в основному бандлі, решта сторінок вантажиться на вимогу.
const PlayerPage = lazy(() => import('./pages/PlayerPage').then((m) => ({ default: m.PlayerPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const LevelsPage = lazy(() => import('./pages/LevelsPage').then((m) => ({ default: m.LevelsPage })));
const MePage = lazy(() => import('./pages/MePage').then((m) => ({ default: m.MePage })));
const ProPage = lazy(() => import('./pages/ProPage').then((m) => ({ default: m.ProPage })));
const PopularPage = lazy(() => import('./pages/PopularPage').then((m) => ({ default: m.PopularPage })));
const CheckPage = lazy(() => import('./pages/CheckPage').then((m) => ({ default: m.CheckPage })));
const ModerationPage = lazy(() => import('./pages/ModerationPage').then((m) => ({ default: m.ModerationPage })));
const SuperAdminPage = lazy(() => import('./pages/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })));

export function App() {
  const route = useRoute();
  const { session, profile, myPlayer, isPro, isAdmin, isSuperAdmin, logout } = useAuth();
  const isQa = !!profile?.telegram.startsWith('qa_');

  useEffect(() => trackPageView(route), [route]);
  useEffect(
    () => setSentryRole(!session ? 'guest' : isQa ? 'test' : isSuperAdmin ? 'super' : isAdmin ? 'admin' : isPro ? 'pro' : 'free'),
    [session, isQa, isSuperAdmin, isAdmin, isPro],
  );

  const nav = (names: string[], link: string, label: string) => (
    <a href={link} className={names.includes(route.name) ? 'active' : ''}>
      {label}
    </a>
  );

  return (
    <>
      <header className="topbar">
        <a href={href.players()} className="logo">
          <span className="logo__ball" aria-hidden />
          Padel<b>LVL</b>
        </a>
        <nav>
          {nav(['players', 'player'], href.players(), 'Гравці')}
          {nav(['check'], href.check(), 'Перевірка заявок')}
          {nav(['popular'], href.popular(), 'Популярні')}
          {nav(['levels'], href.levels(), 'Рівні')}
          {nav(['pro'], href.pro(), 'Pro')}
          {isAdmin && nav(['moderation'], href.moderation(), 'Модерація')}
          {isSuperAdmin && nav(['superadmin'], href.superadmin(), 'Суперадмін')}
          {nav(['about'], href.about(), 'Про проєкт')}
        </nav>
        <div className="userbox">
          {session && profile ? (
            <>
              <a href={href.me()} className="userbox__me" title="Мій профіль">
                <Avatar src={myPlayer?.photo_url} name={myPlayer?.full_name ?? profile.display_name} size={30} />
                <span>{myPlayer?.full_name ?? profile.display_name}</span>
              </a>
              {isAdmin && <span className="plan plan--admin">{isSuperAdmin ? 'SUPERADMIN' : 'ADMIN'}</span>}
              {(isPro || !isAdmin) && <span className={`plan plan--${isPro ? 'pro' : 'free'}`}>{isPro ? 'PRO' : 'FREE'}</span>}
              <button className="btn btn--sm btn--dark" onClick={logout}>
                Вийти
              </button>
            </>
          ) : (
            <a href={href.me()} className="btn btn--sm btn--primary">
              Увійти
            </a>
          )}
        </div>
      </header>
      {isQa && (
        <div className="qa-banner" role="status">
          Тестовий акаунт <b>{profile!.display_name}</b> (@{profile!.telegram})
          <TestAccounts compact />
        </div>
      )}
      <main>
        <Suspense fallback={<p className="muted page">Завантаження…</p>}>
        {route.name === 'players' && <PlayersPage />}
        {route.name === 'player' && <PlayerPage key={route.id} id={route.id} />}
        {route.name === 'me' && <MePage />}
        {route.name === 'levels' && <LevelsPage />}
        {route.name === 'pro' && <ProPage order={route.order} />}
        {route.name === 'superadmin' && <SuperAdminPage />}
        {route.name === 'moderation' && <ModerationPage />}
        {route.name === 'check' && <CheckPage />}
        {route.name === 'popular' && <PopularPage />}
        {route.name === 'about' && <AboutPage />}
        </Suspense>
      </main>
      <footer className="footer muted small">Padel LVL · відкрита база рівнів гравців у падел</footer>
    </>
  );
}
