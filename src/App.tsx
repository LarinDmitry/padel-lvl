import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Avatar } from './components/Avatar';
import { PlayerSkeleton } from './components/Skeleton';
import { trackPageView } from './lib/analytics';
import { useAuth } from './lib/auth';
import { setSentryRole } from './lib/sentry';
import { href, ROUTE_TITLE, useRoute } from './lib/router';
import { PlayersPage } from './pages/PlayersPage';

// Головна (список) — в основному бандлі, решта сторінок вантажиться на вимогу.
// Якщо чанк не завантажився й сторінка вже перезавантажується (main.tsx), імпорт повертає undefined —
// тоді чекаємо перезавантаження з «Завантаження…», а не падаємо (SENTRY-01).
function page<K extends string, M extends Record<K, ComponentType<any>>>(load: () => Promise<M>, name: K) {
  return lazy(() => load().then((m) => (m ? { default: m[name] } : new Promise<never>(() => undefined))));
}
const PlayerPage = page(() => import('./pages/PlayerPage'), 'PlayerPage');
const AboutPage = page(() => import('./pages/AboutPage'), 'AboutPage');
const LevelsPage = page(() => import('./pages/LevelsPage'), 'LevelsPage');
const MePage = page(() => import('./pages/MePage'), 'MePage');
const ProPage = page(() => import('./pages/ProPage'), 'ProPage');
const PopularPage = page(() => import('./pages/PopularPage'), 'PopularPage');
const PartnersPage = page(() => import('./pages/PartnersPage'), 'PartnersPage');
const CheckPage = page(() => import('./pages/CheckPage'), 'CheckPage');
const ModerationPage = page(() => import('./pages/ModerationPage'), 'ModerationPage');
const SuperAdminPage = page(() => import('./pages/SuperAdminPage'), 'SuperAdminPage');

export function App() {
  const route = useRoute();
  useEffect(() => {
    if (route.name !== 'player') document.title = ROUTE_TITLE[route.name];
  }, [route.name]);
  // меню-стрічка на вузьких екранах (GUEST-UI-01): прокручуємо до активного пункту й показуємо, що є ще пункти збоку
  const navRef = useRef<HTMLElement>(null);
  const [navMore, setNavMore] = useState({ left: false, right: false });
  const measureNav = () => {
    const n = navRef.current;
    if (!n) return;
    const left = n.scrollLeft > 4;
    const right = n.scrollLeft + n.clientWidth < n.scrollWidth - 4;
    setNavMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  useEffect(() => {
    const n = navRef.current;
    const a = n?.querySelector<HTMLElement>('a.active');
    if (n && a && n.scrollWidth > n.clientWidth) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2;
    measureNav();
  }, [route.name]);
  useEffect(() => {
    window.addEventListener('resize', measureNav);
    return () => window.removeEventListener('resize', measureNav);
  }, []);
  // висока шапка (великий шрифт, вузьке вікно) не липне — інакше займає до половини екрана (LAYOUT-05)
  const headerRef = useRef<HTMLElement>(null);
  const [tallHeader, setTallHeader] = useState(false);
  useEffect(() => {
    const h = headerRef.current;
    if (!h || typeof ResizeObserver === 'undefined') return;
    const check = () => setTallHeader(h.offsetHeight > window.innerHeight * 0.2);
    const ro = new ResizeObserver(check);
    ro.observe(h);
    window.addEventListener('resize', check);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', check);
    };
  }, []);
  const { session, profile, myPlayer, isPro, isAdmin, isSuperAdmin, logout } = useAuth();

  useEffect(() => trackPageView(route), [route]);
  useEffect(
    () => setSentryRole(!session ? 'guest' : isSuperAdmin ? 'super' : isAdmin ? 'admin' : isPro ? 'pro' : 'free'),
    [session, isSuperAdmin, isAdmin, isPro],
  );

  const nav = (names: string[], link: string, label: string) => (
    <a href={link} className={names.includes(route.name) ? 'active' : ''} onClick={toTopIfSame}>
      {label}
    </a>
  );

  return (
    <>
      <header ref={headerRef} className={`topbar${isAdmin ? ' topbar--admin' : ''}${tallHeader ? ' topbar--static' : ''}`}>
        <a href={href.players()} className="logo" onClick={toTopIfSame}>
          <span className="logo__ball" aria-hidden />
          Padel<b>LVL</b>
        </a>
        <nav ref={navRef} onScroll={measureNav} className={`${navMore.left ? 'nav--more-left' : ''} ${navMore.right ? 'nav--more-right' : ''}`.trim() || undefined}>
          {nav(['players', 'player'], href.players(), 'Гравці')}
          {nav(['check'], href.check(), 'Перевірка заявок')}
          {nav(['popular'], href.popular(), 'Популярні')}
          {nav(['partners'], href.partners(), 'Пошук партнера')}
          {nav(['levels'], href.levels(), 'Рівні')}
          {nav(['pro'], href.pro(), 'Pro')}
          {isAdmin && nav(['moderation'], href.moderation(), 'Модерація')}
          {isSuperAdmin && nav(['superadmin'], href.superadmin(), 'Суперадмін')}
          {nav(['about'], href.about(), 'Про проєкт')}
        </nav>
        <div className="userbox">
          {session && profile ? (
            <>
              <a href={href.me()} className="userbox__me" title="Мій профіль" aria-label="Мій профіль">
                <Avatar src={myPlayer?.photo_url} name={myPlayer?.full_name ?? profile.display_name} size={30} decorative />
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
      <main>
        <ErrorBoundary resetKey={route.name}>
        <Suspense fallback={route.name === 'player' ? <PlayerSkeleton /> : <p className="muted page">Завантаження…</p>}>
        {route.name === 'players' && <PlayersPage />}
        {route.name === 'player' && <PlayerPage key={route.id} id={route.id} />}
        {route.name === 'me' && <MePage />}
        {route.name === 'levels' && <LevelsPage />}
        {route.name === 'pro' && <ProPage order={route.order} />}
        {route.name === 'superadmin' && <SuperAdminPage />}
        {route.name === 'moderation' && <ModerationPage />}
        {route.name === 'check' && <CheckPage />}
        {route.name === 'popular' && <PopularPage />}
        {route.name === 'partners' && <PartnersPage />}
        {route.name === 'about' && <AboutPage />}
        {route.name === 'notfound' && (
          <div className="page empty">
            <h1>Сторінку не знайдено</h1>
            <p className="muted">Можливо, посилання застаріло або в ньому помилка.</p>
            <a className="btn btn--primary" href={href.players()}>
              До списку гравців
            </a>
          </div>
        )}
        </Suspense>
        </ErrorBoundary>
      </main>
      <footer className="footer muted small">Padel LVL · відкрита база рівнів гравців у падел</footer>
    </>
  );
}

/** Клік по пункту меню / логотипу тієї ж сторінки: адреса не змінюється, тож самі прокручуємо вгору (LAYOUT-07). */
function toTopIfSame(e: React.MouseEvent<HTMLAnchorElement>) {
  const target = e.currentTarget.getAttribute('href') ?? '';
  const here = location.hash || '#/';
  if (target === here || (target === '#/' && here === '#')) window.scrollTo({ top: 0, behavior: 'smooth' });
}
