import { useCallback, useEffect, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { PlayerForm } from '../components/PlayerForm';
import { IS_DEMO } from '../config';
import { fmtDate, fmtNum, pluralVotes } from '../lib/format';
import { LEVELS, levelByValue, levelColor } from '../lib/levels';
import { rankedinProfileUrl, upfCategoryLabel } from '../lib/rankedin';
import { href } from '../lib/router';
import { isConfident, SCORE_CONFIG } from '../lib/score';
import { myVote, store } from '../lib/store';
import { syncExternal } from '../lib/sync';
import { telegramUrl } from '../lib/telegram';
import type { PlayerRow } from '../lib/types';

export function PlayerPage({ id }: { id: string }) {
  const [player, setPlayer] = useState<PlayerRow | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [vote, setVote] = useState<number | null>(() => myVote(id));
  const [voting, setVoting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);

  const load = useCallback(
    () =>
      store
        .getPlayer(id)
        .then(setPlayer)
        .catch((e) => setError((e as Error).message)),
    [id],
  );

  useEffect(() => {
    void load();
    setVote(myVote(id));
  }, [id, load]);

  if (error) return <p className="error page">Ошибка: {error}</p>;
  if (player === undefined) return <p className="muted page">Загрузка…</p>;
  if (player === null)
    return (
      <div className="page empty">
        <h2>Игрок не найден</h2>
        <a href={href.players()}>← К списку игроков</a>
      </div>
    );

  const castVote = async (level: number | null) => {
    setVoting(true);
    try {
      await store.castVote(player.id, level);
      setVote(level);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setVoting(false);
    }
  };

  const refresh = async () => {
    setSyncing(true);
    setSyncErrors([]);
    try {
      const { patch, errors } = await syncExternal(player);
      setSyncErrors(errors);
      if (Object.keys(patch).length) await store.updatePlayer(player.id, patch);
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const { stats } = player;
  const maxBar = Math.max(1, ...stats.distribution);
  const systemLevel = levelByValue(player.system);

  return (
    <div className="page player-page">
      <a href={href.players()} className="back">
        ← Все игроки
      </a>

      <section className="card hero">
        <Avatar src={player.photo_url} name={player.full_name} size={132} />
        <div className="hero__info">
          <h1>{player.full_name}</h1>
          <p className="muted">
            {player.telegram && (
              <a href={telegramUrl(player.telegram)} target="_blank" rel="noreferrer">
                @{player.telegram}
              </a>
            )}
            {player.telegram && player.city && ' · '}
            {player.city}
            {player.gender && ` · ${player.gender === 'm' ? 'М' : 'Ж'}`}
          </p>
          <div className="hero__levels">
            <div>
              <span className="label">Система</span>
              <LevelBadge value={player.system} showExact size="lg" muted={player.system != null && !isConfident(stats)} />
              <span className="muted small">{stats.votes_count ? pluralVotes(stats.votes_count) : 'нет оценок'}</span>
            </div>
            <div>
              <span className="label">Самооценка</span>
              <LevelBadge value={player.self_level} size="lg" />
              <span className="muted small">{player.self_level ? levelByValue(player.self_level)?.title : 'не указана'}</span>
            </div>
          </div>
          {systemLevel && <p className="hero__desc">{systemLevel.description}</p>}
          {player.system != null && !isConfident(stats) && (
            <p className="hint">Оценок пока меньше {SCORE_CONFIG.MIN_CONFIDENT_VOTES}: итог может быть неточным.</p>
          )}
        </div>
        <button className="btn hero__edit" onClick={() => setEditing(true)}>
          Редактировать
        </button>
      </section>

      <div className="cols">
        <section className="card">
          <h2>Ваша оценка</h2>
          <p className="hint">
            Оценки анонимны: видно только распределение. {IS_DEMO ? 'В демо-режиме' : 'Пока нет регистрации, и'} один браузер даёт один голос за игрока (его можно изменить).
          </p>
          <div className="level-grid">
            {LEVELS.map((l) => (
              <button
                key={l.value}
                className={`level-btn${vote === l.value ? ' active' : ''}`}
                style={{ '--badge': levelColor(l.value) } as React.CSSProperties}
                disabled={voting}
                onClick={() => castVote(l.value)}
                title={l.description}
              >
                <b>{l.code}</b>
                <span>{l.title}</span>
              </button>
            ))}
          </div>
          {vote != null && (
            <button className="btn btn--sm btn--ghost" disabled={voting} onClick={() => castVote(null)}>
              Отозвать мою оценку
            </button>
          )}

          <h3>Распределение оценок</h3>
          <div className="bars">
            {LEVELS.map((l, i) => (
              <div key={l.value} className="bars__col" title={`${l.code}: ${stats.distribution[i] ?? 0}`}>
                <span className="bars__n">{stats.distribution[i] || ''}</span>
                <div
                  className="bars__bar"
                  style={{ height: `${((stats.distribution[i] ?? 0) / maxBar) * 100}%`, background: levelColor(l.value) }}
                />
                <span className="bars__label">{l.code}</span>
              </div>
            ))}
          </div>
          <p className="hint">
            Администраторы турниров (появятся на 2-м этапе) голосуют открыто, их голос весит ×{SCORE_CONFIG.ADMIN_WEIGHT}.
          </p>
        </section>

        <section className="card">
          <div className="row between">
            <h2>Рейтинги в других сервисах</h2>
            <button className="btn btn--sm" onClick={refresh} disabled={syncing || (!player.rankedin_id && !player.dropball_url)}>
              {syncing ? 'Обновляю…' : '↻ Обновить'}
            </button>
          </div>
          <p className="hint">Обновлено: {fmtDate(player.ext_updated_at)}</p>
          {syncErrors.map((e) => (
            <p key={e} className="error small">
              {e}
            </p>
          ))}

          <dl className="ratings">
            <Rating
              name="Rankedin"
              link={player.rankedin_id ? rankedinProfileUrl(player.rankedin_id) : null}
              value={fmtNum(player.rankedin_skill)}
              sub={player.rankedin_fed_skill != null ? `${player.rankedin_fed_name ?? 'Федерация'}: ${fmtNum(player.rankedin_fed_skill)}` : player.rankedin_id ? null : 'профиль не привязан'}
              auto
            />
            <Rating
              name="Рейтинг УПФ"
              link={player.rankedin_id ? rankedinProfileUrl(player.rankedin_id) : null}
              value={player.upf_points != null ? `${fmtNum(player.upf_points, 0)} очк.` : '—'}
              sub={
                player.upf_points != null
                  ? `место ${player.upf_place} · ${upfCategoryLabel(player.upf_category)}`
                  : player.rankedin_id
                    ? 'нет в текущем рейтинге'
                    : 'нужен профиль Rankedin'
              }
              auto
            />
            <Rating name="Racket ID" value={fmtNum(player.racketid_rating, 0)} sub="вводится вручную" />
            <Rating
              name="PADO"
              value={player.pado_elo != null ? `${fmtNum(player.pado_elo, 0)} ELO` : '—'}
              sub={player.pado_level != null ? `LVL ${fmtNum(player.pado_level)} · вручную` : 'вводится вручную'}
            />
            <Rating
              name="DropBall"
              link={player.dropball_url}
              value={fmtNum(player.dropball_rating)}
              sub={[player.dropball_level && `рівень ${player.dropball_level}`, IS_DEMO ? 'вручную' : 'авто по ссылке'].filter(Boolean).join(' · ')}
              auto={!IS_DEMO}
            />
          </dl>
        </section>
      </div>

      {editing && (
        <PlayerForm
          player={player}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function Rating({ name, value, sub, link, auto }: { name: string; value: string; sub?: string | null; link?: string | null; auto?: boolean }) {
  return (
    <div className="rating">
      <dt>
        {link ? (
          <a href={link} target="_blank" rel="noreferrer">
            {name} ↗
          </a>
        ) : (
          name
        )}
        {auto && <span className="tag">авто</span>}
      </dt>
      <dd>
        <b>{value}</b>
        {sub && <span className="muted small">{sub}</span>}
      </dd>
    </div>
  );
}
