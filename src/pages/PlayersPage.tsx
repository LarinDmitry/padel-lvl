import { track } from '../lib/analytics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { FlagCell } from '../components/Flags';
import { LevelBadge } from '../components/LevelBadge';
import { LoadError } from '../components/LoadError';
import { ListSkeleton } from '../components/Skeleton';
import { foldName } from '../lib/names';
import { Pager } from '../components/Pager';
import { lazy, Suspense } from 'react';
const PlayerForm = lazy(() => import('../components/PlayerForm').then((m) => ({ default: m.PlayerForm })));
import { ProLock } from '../components/ProLock';
import { RoleBadges } from '../components/RoleBadges';
import { PopularCup } from '../components/PopularCup';
import { TelegramLogin } from '../components/TelegramLogin';
import { listPlayers } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtNum, pluralVotes } from '../lib/format';
import { LEVELS } from '../lib/levels';
import { upfCategoryLabel } from '../lib/rankedin';
import { href } from '../lib/router';
import { isConfident } from '../lib/score';
import type { PlayerRow } from '../lib/types';

const PAGE_SIZE = 20;

// Стан списку (пошук, фільтри, сортування, сторінка, прокрутка) — у sessionStorage вкладки,
// щоб після сторінки гравця повернутися туди ж, де були.
const LIST_STATE_KEY = 'padel-lvl:players-list';
type ListState = { query: string; levelFilter: string; flaggedOnly: boolean; sort: { key: SortKey; dir: 1 | -1 }; page: number; scrollY: number };
function readListState(): Partial<ListState> {
  try {
    return JSON.parse(sessionStorage.getItem(LIST_STATE_KEY) ?? '{}') as Partial<ListState>;
  } catch {
    return {};
  }
}

// Останній завантажений список — щоб після картки гравця таблиця з'явилася одразу й прокрутка
// повернулася на місце; свіжі дані довантажуються тихо поверх (A11Y-PERF-09).
let listCache: { key: string; rows: PlayerRow[] } | null = null;

type SortKey = 'name' | 'system' | 'self' | 'votes' | 'rankedin' | 'upf' | 'racketid' | 'pado' | 'dropball';

const SORTERS: Record<SortKey, (p: PlayerRow) => number | string | null> = {
  name: (p) => p.full_name.toLowerCase(),
  system: (p) => p.system,
  self: (p) => p.self_level,
  votes: (p) => p.stats.votes_count,
  rankedin: (p) => p.pro?.rankedin_skill ?? null,
  upf: (p) => p.pro?.upf_points ?? null,
  racketid: (p) => p.pro?.racketid_rating ?? null,
  pado: (p) => p.pro?.pado_elo ?? null,
  dropball: (p) => p.pro?.dropball_rating ?? null,
};
const PRO_SORTS: SortKey[] = ['rankedin', 'upf', 'racketid', 'pado', 'dropball'];

export function PlayersPage() {
  const { session, isPro, isAdmin, myPlayer, loading: authLoading } = useAuth();
  const canSeeFlags = isPro || isAdmin;
  const cacheKey = `${session?.user.id ?? ''}:${isPro}`;
  const [players, setPlayers] = useState<PlayerRow[] | null>(() => (listCache && listCache.key === cacheKey ? listCache.rows : null));
  const [error, setError] = useState<string | null>(null);
  const [saved] = useState(readListState);
  const [query, setQuery] = useState(saved.query ?? '');
  const [levelFilter, setLevelFilter] = useState(saved.levelFilter ?? '');
  const [flaggedOnly, setFlaggedOnly] = useState(saved.flaggedOnly ?? false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(
    saved.sort && saved.sort.key in SORTERS ? saved.sort : { key: 'name', dir: 1 },
  );
  const [page, setPage] = useState(saved.page ?? 1);
  const scrollRef = useRef(saved.scrollY ?? 0);
  const restoreScroll = useRef(scrollRef.current > 0);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    let alive = true;
    listPlayers(!!session)
      .then((rows) => {
        listCache = { key: cacheKey, rows };
        if (alive) setPlayers(rows);
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [session, isPro, authLoading]);

  const visible = useMemo(() => {
    if (!players) return [];
    // кожне слово запиту — в імені, ніку або місті, у будь-якому порядку («ларін дмитро» = «Дмитро Ларін»)
    const tokens = foldName(query).split(/\s+/).map((t) => t.replace(/^@/, '')).filter(Boolean);
    const filtered = players.filter((p) => {
      const hay = foldName(`${p.full_name} ${p.telegram} ${p.city ?? ''}`);
      if (tokens.some((t) => !hay.includes(t))) return false;
      if (levelFilter && Math.round(p.system ?? -1) !== Number(levelFilter)) return false;
      if (flaggedOnly && canSeeFlags && !p.flags.length && !p.mismatch) return false;
      return true;
    });
    const get = SORTERS[sort.key];
    return filtered.sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return a.full_name.localeCompare(b.full_name, 'uk');
      if (va == null) return 1;
      if (vb == null) return -1;
      const cmp = typeof va === 'string' && typeof vb === 'string' ? va.localeCompare(vb, 'uk') : va < vb ? -1 : va > vb ? 1 : 0;
      // За рівності — за прізвищем та ім'ям, щоб порядок був стабільним.
      return cmp * sort.dir || a.full_name.localeCompare(b.full_name, 'uk');
    });
  }, [players, query, levelFilter, flaggedOnly, canSeeFlags, sort]);

  // Фільтр або сортування змінилися — повертаємося на першу сторінку (але не під час відновлення стану).
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setPage(1);
  }, [query, levelFilter, flaggedOnly, sort]);

  // запам'ятовуємо стан списку; прокрутку — під час прокручування
  useEffect(() => {
    const st: ListState = { query, levelFilter, flaggedOnly, sort, page, scrollY: scrollRef.current };
    sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify(st));
  }, [query, levelFilter, flaggedOnly, sort, page]);
  useEffect(() => {
    let t = 0;
    const onScroll = () => {
      if (restoreScroll.current) return;
      scrollRef.current = window.scrollY;
      clearTimeout(t);
      t = window.setTimeout(() => {
        const st = readListState();
        sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify({ ...st, scrollY: scrollRef.current }));
      }, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  // після повернення на список — прокручуємо туди, де були, коли таблиця вже намальована
  useEffect(() => {
    if (!players || !restoreScroll.current) return;
    const y = scrollRef.current;
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
      restoreScroll.current = false;
    });
  }, [players]);

  // аналітика: сам текст пошуку не надсилаємо, лише факт і кількість знайдених
  useEffect(() => {
    if (query.trim().length < 2) return;
    const t = setTimeout(() => track('search', { found: visible.length }), 2000);
    return () => clearTimeout(t);
  }, [query]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const pageRows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  // Заголовок — кнопка (Enter/Space, aria-sort для читача екрана, A11Y-PERF-05);
  // Pro-колонка без Pro — посилання на сторінку Pro, а не мовчазний клік (GUEST-F-08).
  const th = (key: SortKey, label: string, title?: string) => {
    const locked = PRO_SORTS.includes(key) && !isPro;
    const on = sort.key === key;
    if (locked)
      return (
        <th className="pro-col" title={`${title ? title + '. ' : ''}Сортування за рейтингами — у Pro`}>
          <a className="th-sort th-sort--pro" href={href.pro()}>
            {label}
            <span className="pro-tag">PRO</span>
          </a>
        </th>
      );
    return (
      <th className={`sortable${on ? ' sorted' : ''}`} title={title} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
        <button type="button" className="th-sort" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'name' ? 1 : -1 }))}>
          {label}
          {on && <span className="arrow" aria-hidden>{sort.dir === 1 ? '▲' : '▼'}</span>}
        </button>
      </th>
    );
  };

  const proCell = (p: PlayerRow, has: boolean | undefined, render: () => React.ReactNode) =>
    p.pro ? render() : <ProLock has={!!has} />;

  return (
    <div className="page">
      <h1 className="sr-only">Padel LVL — рівні гравців у падел</h1>
      {!authLoading && !session && (
        <div className="callout">
          <div>
            <b>Увійдіть через Telegram</b>, щоб оцінювати гравців, створити свій профіль і додавати гравців.
          </div>
          <TelegramLogin size="medium" />
        </div>
      )}
      {session && !myPlayer && (
        <div className="callout">
          <div>
            <b>Створіть свій профіль гравця</b>: фото, самооцінка й запис голосу. Без нього оцінювати інших не можна.
          </div>
          <a className="btn btn--primary" href={href.me()}>
            Створити профіль
          </a>
        </div>
      )}

      <div className="toolbar">
        <input className="search" type="search" placeholder="Пошук: прізвище, ім'я, @нік або область" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} aria-label="Фільтр за рівнем системи">
          <option value="">Усі рівні</option>
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.code} — {l.title}
            </option>
          ))}
        </select>
        {/* позначки адміністраторів бачать лише Pro й адміністратори — іншим фільтр завжди порожній (ADMIN-09) */}
        {canSeeFlags && (
          <label className="toggle">
            <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
            Лише з позначками
          </label>
        )}
        {/* додавати інших — після свого профілю (банер вище кличе спершу створити його) (PROFILE-EDIT-13) */}
        {session && (myPlayer || isAdmin) && (
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Додати гравця
          </button>
        )}
      </div>

      {error && <LoadError error={error} what="список гравців" />}
      {!players && !error && <ListSkeleton />}
      {players && players.length === 0 && (
        <div className="empty">
          <h2>Поки нікого немає</h2>
          <p>Увійдіть і створіть свій профіль першим.</p>
        </div>
      )}

      {players && players.length > 0 && (
        <div className="table-wrap">
          {/* без Pro на телефоні колонки рейтингів — лише замки: ховаємо їх, щоб таблиця вміщалася без прокрутки (GUEST-UI-03) */}
          <table className={`players${isPro ? '' : ' players--locked'}`}>
            <thead>
              <tr>
                {th('name', 'Гравець')}
                {th('system', 'Система', 'Середня оцінка спільноти та адміністраторів; число — індекс рівня D = 1 … A = 9')}
                {th('self', 'Самооц.', 'Самооцінка гравця')}
                {th('votes', 'Оцінки', 'Кількість оцінок рівня')}
                {th('rankedin', 'Rankedin', 'Skill Rating Padel')}
                {th('upf', 'УПФ', 'Очки в рейтингу Федерації паделу України')}
                {th('racketid', 'Racket ID')}
                {th('pado', 'PADO')}
                {th('dropball', 'DropBall')}
                <th className="flag-col">
                  <span className="sr-only">Позначки адміністраторів</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((p) => (
                <tr
                  key={p.id}
                  className={p.flags.length || p.mismatch ? 'row--flagged' : undefined}
                  onClick={() => (location.hash = href.player(p.id))}
                >
                  <td className="player-cell">
                    <Avatar src={p.photo_url} name={p.full_name} />
                    <div>
                      <a href={href.player(p.id)} onClick={(e) => e.stopPropagation()}>
                        {p.full_name}
                      </a>
                      <RoleBadges badges={p.badges} />
                      <PopularCup playerId={p.id} />
                      <div className="muted small player-cell__nick">@{p.telegram}</div>
                    </div>
                  </td>
                  <td>
                    <LevelBadge value={p.system} showExact muted={p.system != null && !isConfident(p.stats)} />
                  </td>
                  <td>
                    <LevelBadge value={p.self_level} size="sm" />
                  </td>
                  <td className="num muted" title={pluralVotes(p.stats.votes_count)}>
                    {p.stats.votes_count || '—'}
                  </td>
                  <td className="num pro-col">
                    {proCell(p, p.sources?.has_rankedin, () => (
                      <>
                        {fmtNum(p.pro!.rankedin_skill)}
                        {p.pro!.rankedin_fed_skill != null && <div className="muted small">фед. {fmtNum(p.pro!.rankedin_fed_skill)}</div>}
                      </>
                    ))}
                  </td>
                  <td className="num pro-col">
                    {proCell(p, p.sources?.has_upf, () =>
                      p.pro!.upf_points != null ? (
                        <>
                          {fmtNum(p.pro!.upf_points, 0)}
                          <div className="muted small">
                            #{p.pro!.upf_place} · {upfCategoryLabel(p.pro!.upf_category)}
                          </div>
                        </>
                      ) : (
                        '—'
                      ),
                    )}
                  </td>
                  <td className="num pro-col">{proCell(p, p.sources?.has_racketid, () => fmtNum(p.pro!.racketid_rating))}</td>
                  <td className="num pro-col">{proCell(p, p.sources?.has_pado, () => fmtNum(p.pro!.pado_elo, 0))}</td>
                  <td className="num pro-col">{proCell(p, p.sources?.has_dropball, () => fmtNum(p.pro!.dropball_rating))}</td>
                  <td className="flag-col">
                    <FlagCell flags={p.flags} mismatch={p.mismatch} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && <p className="muted pad">Ніхто не підходить під фільтр.</p>}
          <Pager
            page={current}
            total={pages}
            onChange={(n) => {
              setPage(n);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
          {visible.length > PAGE_SIZE && (
            <p className="muted small pager__info">
              {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, visible.length)} з {visible.length}
            </p>
          )}
        </div>
      )}
      {!isPro && players && players.length > 0 && (
        <p className="hint">
          🔒 Рейтинги з Rankedin, УПФ, Racket ID, PADO і DropBall та запис голосу гравця доступні в <a href={href.pro()}>Pro</a>.
        </p>
      )}

      {adding && (
        <Suspense fallback={null}>
        <PlayerForm
          onClose={() => setAdding(false)}
          onSaved={(p) => {
            setAdding(false);
            // після додавання іншого гравця картка одразу запропонує запросити його
            if (!p.owner_id) sessionStorage.setItem('padel-lvl:invite', p.id);
            location.hash = href.player(p.id);
          }}
        />
        </Suspense>
      )}
    </div>
  );
}
