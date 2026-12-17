import { Avatar } from './components/Avatar';
import { useAuth } from './lib/auth';
import { href, useRoute } from './lib/router';
import { AboutPage } from './pages/AboutPage';
import { LevelsPage } from './pages/LevelsPage';
import { MePage } from './pages/MePage';
import { PlayerPage } from './pages/PlayerPage';
import { PlayersPage } from './pages/PlayersPage';
import { ProPage } from './pages/ProPage';
import { CheckPage } from './pages/CheckPage';
import { ModerationPage } from './pages/ModerationPage';
import { SuperAdminPage } from './pages/SuperAdminPage';

export function App() {
  const route = useRoute();
  const { session, profile, myPlayer, isPro, isAdmin, isSuperAdmin, logout } = useAuth();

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
        </nav>
        <div className="userbox">
          {session && profile ? (
            <>
              <a href={href.me()} className="userbox__me" title="Мій профіль">
                <Avatar src={myPlayer?.photo_url} name={profile.display_name} size={30} />
                <span>{profile.display_name}</span>
              </a>
              {isAdmin && <span className="plan plan--admin">{isSuperAdmin ? 'SUPERADMIN' : 'ADMIN'}</span>}
              <span className={`plan plan--${isPro ? 'pro' : 'free'}`}>{isPro ? 'PRO' : 'FREE'}</span>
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
      <main>
        {route.name === 'players' && <PlayersPage />}
        {route.name === 'player' && <PlayerPage key={route.id} id={route.id} />}
        {route.name === 'me' && <MePage />}
        {route.name === 'levels' && <LevelsPage />}
        {route.name === 'pro' && <ProPage />}
        {route.name === 'superadmin' && <SuperAdminPage />}
        {route.name === 'moderation' && <ModerationPage />}
        {route.name === 'check' && <CheckPage />}
        {route.name === 'about' && <AboutPage />}
      </main>
      <footer className="footer muted small">Padel LVL · відкрита база рівнів гравців у падел</footer>
    </>
  );
}
