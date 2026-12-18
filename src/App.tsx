import { lazy, Suspense } from 'react';
import { Avatar } from './components/Avatar';
import { useAuth } from './lib/auth';
import { href, useRoute } from './lib/router';
import { PlayersPage } from './pages/PlayersPage';

// Главная (список) — в основном бандле, остальные страницы грузятся по требованию.
const PlayerPage = lazy(() => import('./pages/PlayerPage').then((m) => ({ default: m.PlayerPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const LevelsPage = lazy(() => import('./pages/LevelsPage').then((m) => ({ default: m.LevelsPage })));
const MePage = lazy(() => import('./pages/MePage').then((m) => ({ default: m.MePage })));
const ProPage = lazy(() => import('./pages/ProPage').then((m) => ({ default: m.ProPage })));
const CheckPage = lazy(() => import('./pages/CheckPage').then((m) => ({ default: m.CheckPage })));
const ModerationPage = lazy(() => import('./pages/ModerationPage').then((m) => ({ default: m.ModerationPage })));
const SuperAdminPage = lazy(() => import('./pages/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })));
const QaPage = lazy(() => import('./pages/QaPage').then((m) => ({ default: m.QaPage })));

export function App() {
  const route = useRoute();
  const { session, profile, myPlayer, isPro, isAdmin, isSuperAdmin, logout, qaOrigin, returnFromQa } = useAuth();
  const isQa = !!profile?.telegram.startsWith('qa_');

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
          {nav(['levels'], href.levels(), 'Рівні')}
          {nav(['pro'], href.pro(), 'Pro')}
          {isAdmin && nav(['moderation'], href.moderation(), 'Модерація')}
          {isSuperAdmin && nav(['superadmin'], href.superadmin(), 'Суперадмін')}
          {nav(['about'], href.about(), 'Про проєкт')}
          {(isSuperAdmin || qaOrigin) && nav(['qa'], href.qa(), 'Тест-вхід')}
        </nav>
        <div className="userbox">
          {session && profile ? (
            <>
              <a href={href.me()} className="userbox__me" title="Мій профіль">
                <Avatar src={myPlayer?.photo_url} name={profile.display_name} size={30} />
                <span>{profile.display_name}</span>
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
          Тестовий акаунт <b>@{profile!.telegram}</b>
          {qaOrigin && (
            <>
              {' '}· <a href={href.qa()}>змінити роль</a> ·{' '}
              <button type="button" className="linklike" onClick={() => void returnFromQa().then(() => (location.hash = href.qa()))}>
                повернутися до @{qaOrigin}
              </button>
            </>
          )}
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
        {route.name === 'about' && <AboutPage />}
        {route.name === 'qa' && <QaPage />}
        </Suspense>
      </main>
      <footer className="footer muted small">Padel LVL · відкрита база рівнів гравців у падел</footer>
    </>
  );
}
