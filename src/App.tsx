import { IS_DEMO } from './config';
import { AboutPage } from './pages/AboutPage';
import { LevelsPage } from './pages/LevelsPage';
import { PlayerPage } from './pages/PlayerPage';
import { PlayersPage } from './pages/PlayersPage';
import { href, useRoute } from './lib/router';

export function App() {
  const route = useRoute();
  const nav = (name: string, link: string, label: string) => (
    <a href={link} className={route.name === name || (name === 'players' && route.name === 'player') ? 'active' : ''}>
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
          {nav('players', href.players(), 'Игроки')}
          {nav('levels', href.levels(), 'Уровни')}
          {nav('about', href.about(), 'О проекте')}
        </nav>
      </header>
      {IS_DEMO && (
        <div className="demo-banner">
          Демо-режим: база не подключена, данные сохраняются только в этом браузере.
        </div>
      )}
      <main>
        {route.name === 'players' && <PlayersPage />}
        {route.name === 'player' && <PlayerPage key={route.id} id={route.id} />}
        {route.name === 'levels' && <LevelsPage />}
        {route.name === 'about' && <AboutPage />}
      </main>
      <footer className="footer muted small">Padel LVL · открытая база уровней игроков падел</footer>
    </>
  );
}
