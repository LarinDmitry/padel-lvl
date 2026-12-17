import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { PlayerForm } from '../components/PlayerForm';
import { fmtNum, pluralVotes } from '../lib/format';
import { LEVELS } from '../lib/levels';
import { upfCategoryLabel } from '../lib/rankedin';
import { href } from '../lib/router';
import { isConfident } from '../lib/score';
import { store } from '../lib/store';
import type { PlayerRow } from '../lib/types';

type SortKey = 'name' | 'system' | 'self' | 'votes' | 'rankedin' | 'upf' | 'racketid' | 'pado' | 'dropball';

const SORTERS: Record<SortKey, (p: PlayerRow) => number | string | null> = {
  name: (p) => p.full_name.toLowerCase(),
  system: (p) => p.system,
  self: (p) => p.self_level,
  votes: (p) => p.stats.votes_count,
  rankedin: (p) => p.rankedin_skill,
  upf: (p) => p.upf_points,
  racketid: (p) => p.racketid_rating,
  pado: (p) => p.pado_elo ?? (p.pado_level != null ? p.pado_level * 1000 : null),
  dropball: (p) => p.dropball_rating,
};

export function PlayersPage() {
  const [players, setPlayers] = useState<PlayerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'system', dir: -1 });
  const [adding, setAdding] = useState(false);

  const load = () =>
    store
      .listPlayers()
      .then(setPlayers)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    void load();
  }, []);

  const visible = useMemo(() => {
    if (!players) return [];
    const q = query.trim().toLowerCase().replace(/^@/, '');
    const filtered = players.filter((p) => {
      if (q && !p.full_name.toLowerCase().includes(q) && !(p.telegram ?? '').includes(q) && !(p.city ?? '').toLowerCase().includes(q)) return false;
      if (levelFilter && Math.round(p.system ?? -1) !== Number(levelFilter)) return false;
      return true;
    });
    const get = SORTERS[sort.key];
    return filtered.sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return a.full_name.localeCompare(b.full_name, 'ru');
      if (va == null) return 1; // пустые всегда внизу
      if (vb == null) return -1;
      if (va < vb) return -sort.dir;
      if (va > vb) return sort.dir;
      return 0;
    });
  }, [players, query, levelFilter, sort]);

  const th = (key: SortKey, label: string, title?: string) => (
    <th
      className={`sortable${sort.key === key ? ' sorted' : ''}`}
      title={title}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'name' ? 1 : -1 }))}
    >
      {label}
      {sort.key === key && <span className="arrow">{sort.dir === 1 ? '▲' : '▼'}</span>}
    </th>
  );

  return (
    <div className="page">
      <div className="toolbar">
        <input
          className="search"
          type="search"
          placeholder="Поиск по имени, @telegram, городу"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} aria-label="Фильтр по уровню системы">
          <option value="">Все уровни</option>
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.code} — {l.title}
            </option>
          ))}
        </select>
        <button className="btn btn--primary" onClick={() => setAdding(true)}>
          + Добавить игрока
        </button>
      </div>

      {error && <p className="error">Не удалось загрузить игроков: {error}</p>}
      {!players && !error && <p className="muted">Загрузка…</p>}

      {players && players.length === 0 && (
        <div className="empty">
          <h2>Пока никого нет</h2>
          <p>Добавьте первого игрока: имя, фото, Telegram и ссылки на рейтинги в других сервисах.</p>
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Добавить игрока
          </button>
        </div>
      )}

      {players && players.length > 0 && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                {th('name', 'Игрок')}
                {th('system', 'Система', 'Средняя оценка сообщества и администраторов')}
                {th('self', 'Сам', 'Самооценка игрока')}
                {th('votes', 'Оценок')}
                {th('rankedin', 'Rankedin', 'Skill Rating Padel')}
                {th('upf', 'УПФ', 'Очки в рейтинге Украинской падел-федерации')}
                {th('racketid', 'Racket ID')}
                {th('pado', 'PADO')}
                {th('dropball', 'DropBall')}
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} onClick={() => (location.hash = href.player(p.id))}>
                  <td className="player-cell">
                    <Avatar src={p.photo_url} name={p.full_name} />
                    <div>
                      <a href={href.player(p.id)} onClick={(e) => e.stopPropagation()}>
                        {p.full_name}
                      </a>
                      <div className="muted small">
                        {p.telegram && `@${p.telegram}`}
                        {p.telegram && p.city && ' · '}
                        {p.city}
                      </div>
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
                  <td className="num">
                    {fmtNum(p.rankedin_skill)}
                    {p.rankedin_fed_skill != null && <div className="muted small" title={p.rankedin_fed_name ?? ''}>фед. {fmtNum(p.rankedin_fed_skill)}</div>}
                  </td>
                  <td className="num">
                    {p.upf_points != null ? (
                      <>
                        {fmtNum(p.upf_points, 0)}
                        <div className="muted small">
                          #{p.upf_place} · {upfCategoryLabel(p.upf_category)}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="num">{fmtNum(p.racketid_rating, 0)}</td>
                  <td className="num">
                    {p.pado_elo != null ? fmtNum(p.pado_elo, 0) : '—'}
                    {p.pado_level != null && <div className="muted small">LVL {fmtNum(p.pado_level)}</div>}
                  </td>
                  <td className="num">
                    {fmtNum(p.dropball_rating)}
                    {p.dropball_level && <div className="muted small">рівень {p.dropball_level}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && <p className="muted pad">Никто не подходит под фильтр.</p>}
        </div>
      )}

      {adding && (
        <PlayerForm
          onClose={() => setAdding(false)}
          onSaved={(p) => {
            setAdding(false);
            location.hash = href.player(p.id);
          }}
        />
      )}
    </div>
  );
}
