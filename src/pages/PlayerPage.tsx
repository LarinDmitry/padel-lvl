import { track } from '../lib/analytics';
import { PlayerSkeleton } from '../components/Skeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { FlagsPanel } from '../components/Flags';
import { LoadError } from '../components/LoadError';
import { InviteModal } from '../components/InviteModal';
import { NotifyModal } from '../components/NotifyModal';
import { RateRequestModal } from '../components/RateRequestModal';
import { LevelBadge } from '../components/LevelBadge';
import { PlayerAnalytics } from '../components/PlayerAnalytics';
import { lazy, Suspense } from 'react';
const PlayerForm = lazy(() => import('../components/PlayerForm').then((m) => ({ default: m.PlayerForm })));
import { ProLock } from '../components/ProLock';
import { RoleBadges } from '../components/RoleBadges';
import { PopularCup } from '../components/PopularCup';
import { PlayerRank } from '../components/PlayerRank';
import { ProfileViews } from '../components/ProfileViews';
import { CutoutAdmin } from '../components/CutoutAdmin';
import { TelegramLogin } from '../components/TelegramLogin';
import { castVote, getCardPreview, getCoachClubs, getMySkillVote, getMyVote, getPlayer, getPlayerCard, getVoters, syncPlayer, voiceUrl, type PlayerCardRow } from '../lib/api';
import { CardCanvas, CardEditor, CardLightbox, cardFromRow, cardPhotoChanged } from '../components/PlayerCard';
import { useAuth } from '../lib/auth';
import { upfRankingUrl } from '../lib/dropball';
import { fmtDate, fmtNum, plural, pluralVotes } from '../lib/format';
import { LEVELS, levelByValue, levelColor } from '../lib/levels';
import { rankedinProfileUrl, upfCategoryLabel } from '../lib/rankedin';
import { href, RATE_RETURN_KEY, SITE_TITLE } from '../lib/router';
import { regionShort } from '../lib/regions';
import { isConfident, SCORE_CONFIG } from '../lib/score';
import { telegramUrl } from '../lib/telegram';
import type { PlayerRow, Voter } from '../lib/types';

/** Гість відкрив прохання оцінити й пішов входити — щоб порахувати вхід у воронці. */
const RATE_GUEST_KEY = 'padel-lvl:rate-guest';

export function PlayerPage({ id }: { id: string }) {
  const { session, myPlayer, isPro, isAdmin, isSuperAdmin } = useAuth();
  const [player, setPlayer] = useState<PlayerRow | null | undefined>(undefined);
  const [voters, setVoters] = useState<Voter[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [vote, setVote] = useState<number | null>(null);
  const [voting, setVoting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  // помилка оцінки — під кнопками оцінки, а не в «Інших сервісах» (RATE-API-02)
  const [voteError, setVoteError] = useState<string | null>(null);
  const [audio, setAudio] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [card, setCard] = useState<PlayerCardRow | null>(null);
  const [cardEditing, setCardEditing] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardStale, setCardStale] = useState(false);
  const cameByInvite = location.hash.endsWith('/invite');
  // дія з адреси: /rate — прохання оцінити (ідея 6), /notify — налаштування сповіщень, /card — картка (посилання з бота)
  const hashAction = location.hash.match(/^#\/player\/[^/?]+\/([a-z]+)/)?.[1] ?? '';
  const cameByRate = hashAction === 'rate';
  // /rerate — нагадування бота про переоцінку (#11)
  const cameByRerate = hashAction === 'rerate';
  const [rateAsk, setRateAsk] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [ratedNow, setRatedNow] = useState(false);
  // чи вже є моя оцінка навичок — для банера «Оцініть навички» (RATEREQ-03/04)
  const [skillsDone, setSkillsDone] = useState(false);

  useEffect(() => {
    if (cameByInvite) track('invite_open');
    if (cameByRerate) track('rerate_open');
  }, [id]);

  useEffect(() => {
    if (sessionStorage.getItem('padel-lvl:invite') === id) {
      sessionStorage.removeItem('padel-lvl:invite');
      setInviting(true);
    }
  }, [id]);

  const uid = session?.user.id;

  // воронка «Оціни мене»: відкрили прохання → (увійшли) → оцінили
  useEffect(() => {
    if (!cameByRate) return;
    track('rate_request_open', { logged: !!session });
    if (!session) sessionStorage.setItem(RATE_GUEST_KEY, id);
  }, [id]);
  useEffect(() => {
    if (cameByRate && uid && sessionStorage.getItem(RATE_GUEST_KEY) === id) {
      sessionStorage.removeItem(RATE_GUEST_KEY);
      track('rate_request_login');
    }
  }, [cameByRate, uid, id]);

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([getPlayer(id, !!uid), getPlayerCard(id).catch(() => null)]);
      setPlayer(p);
      setCard(c);
      if (uid) setVote(await getMyVote(id, uid));
      if (uid && cameByRate) setSkillsDone(!!(await getMySkillVote(id, uid).catch(() => null)));
      if (isPro) setVoters(await getVoters(id).catch(() => null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, uid, isPro]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (player) document.title = `${player.full_name} · Padel LVL`;
    return () => {
      document.title = SITE_TITLE;
    };
  }, [player?.full_name]);

  const cardData = useMemo(() => (card ? cardFromRow(card) : null), [card]);
  const cardOwner = !!uid && player?.owner_id === uid;
  const canMakeCard = isSuperAdmin || (cardOwner && isPro);
  // власнику (Pro) і суперадміну: чи змінилося фото профілю відтоді, як картку збережено (цифри картка бере наживо)
  useEffect(() => {
    setCardStale(false);
    if (!card || !canMakeCard) return;
    getCardPreview(card.player_id)
      .then((p) => setCardStale(cardPhotoChanged(p)))
      .catch(() => undefined);
  }, [card, canMakeCard]);

  // посилання з повідомлення бота: одразу відкрити налаштування сповіщень або картку
  useEffect(() => {
    if (!player || (hashAction !== 'notify' && hashAction !== 'card')) return;
    if (hashAction === 'notify' && cardOwner) setNotifyOpen(true);
    if (hashAction === 'card' && canMakeCard) setCardEditing(true);
    if (cardOwner || canMakeCard) history.replaceState(null, '', location.pathname + location.search + href.player(id));
  }, [player, hashAction, cardOwner, canMakeCard, id]);

  if (error) return <LoadError error={error} what="профіль гравця" back />;
  if (player === undefined) return <PlayerSkeleton />;
  if (player === null)
    return (
      <div className="page empty">
        <h2>Гравця не знайдено</h2>
        <a href={href.players()}>← До списку гравців</a>
      </div>
    );

  const isOwner = !!uid && player.owner_id === uid;
  const canEdit = !!uid && (isOwner || isAdmin || (!player.owner_id && player.created_by === uid));
  const pro = player.pro;
  // замки — за статусом глядача: у Pro-глядача player.pro буває null просто тому, що даних ще немає.
  // Власник бачить свої рейтинги й без Pro — він сам їх вписав (PROFILE-EDIT-08 / PROFILE-NEW-07)
  const locked = !isPro && !isOwner;
  const src = player.sources;

  const doVote = async (level: number | null) => {
    setVoting(true);
    setError(null);
    setVoteError(null);
    const before = vote;
    setVote(level); // одразу підсвічуємо обране — на повільній мережі інакше здається, що клік не спрацював (RATE-API-05)
    try {
      await castVote(player.id, level);
      if (cameByRate && level != null) {
        track('rate_request_vote', { what: 'level' });
        setRatedNow(true);
      }
      await load();
    } catch (e) {
      setVote(before);
      setVoteError((e as Error).message);
    } finally {
      setVoting(false);
    }
  };
  const alertError = (e: unknown) => setSyncErrors([(e as Error).message]);

  const refresh = async () => {
    setSyncing(true);
    setSyncErrors([]);
    try {
      setSyncErrors(await syncPlayer(player.id, true));
      await load();
    } catch (e) {
      alertError(e);
    } finally {
      setSyncing(false);
    }
  };

  const playVoice = async () => {
    if (!pro?.voice_path) return;
    try {
      setAudio(await voiceUrl(pro.voice_path));
    } catch (e) {
      alertError(e);
    }
  };

  const { stats } = player;
  const maxBar = Math.max(1, ...stats.distribution);
  const systemLevel = levelByValue(player.system);

  let voteBlock: React.ReactNode;
  if (!session) {
    voteBlock = (
      <div className="stack">
        <p className="hint">Оцінювати можуть лише зареєстровані гравці. Увійдіть через Telegram.</p>
        <TelegramLogin size="medium" />
      </div>
    );
  } else if (!myPlayer) {
    voteBlock = (
      <p className="hint">
        Щоб оцінювати, <a href={href.me()}>створіть свій профіль гравця</a> з фото.
      </p>
    );
  } else if (isOwner) {
    voteBlock = <p className="hint">Себе не оцінюють: вкажіть самооцінку в редагуванні профілю.</p>;
  } else {
    voteBlock = (
      <>
        <p className="hint">
          Оцінка прив'язана до вашого профілю. Інші гравці бачать лише розподіл, а користувачі Pro бачать, хто й як оцінив.
        </p>
        <div className="level-grid">
          {LEVELS.map((l) => (
            <button
              key={l.value}
              className={`level-btn${vote === l.value ? ' active' : ''}`}
              aria-pressed={vote === l.value}
              style={{ '--badge': levelColor(l.value) } as React.CSSProperties}
              disabled={voting}
              onClick={() => doVote(l.value)}
              title={l.description}
            >
              <b>{l.code}</b>
              <span>{l.title}</span>
            </button>
          ))}
        </div>
        {vote != null && (
          <button className="btn btn--sm btn--ghost" disabled={voting} onClick={() => doVote(null)}>
            Відкликати мою оцінку
          </button>
        )}
      </>
    );
  }

  return (
    <div className="page player-page">
      <a href={href.players()} className="back">
        ← Усі гравці
      </a>

      {!player.owner_id && !session && (
        <div className="invite-banner">
          <div>
            <b>{cameByInvite ? `Вас запросили в Padel LVL` : 'Це ваш профіль?'}</b>
            <p className="small">
              Увійдіть через Telegram як <b>@{player.telegram}</b> — профіль стане вашим. Зможете вказати самооцінку, записати голос,
              оцінити свої навички й оцінювати інших.
            </p>
          </div>
          <TelegramLogin size="medium" />
        </div>
      )}
      {isOwner && cameByInvite && (
        <div className="invite-banner">
          <div>
            <b>Вітаємо! Тепер це ваш профіль.</b>
            <p className="small">Доповніть його: самооцінка, запис голосу й навички допоможуть іншим зрозуміти ваш рівень.</p>
          </div>
          <button className="btn btn--primary" onClick={() => setEditing(true)}>
            Доповнити профіль
          </button>
        </div>
      )}

      {/* GUEST-F-05: посилання з бота (/rerate, /notify, /card) відкрили без входу — пояснюємо, навіщо ви тут */}
      {!session && (cameByRerate || hashAction === 'notify' || hashAction === 'card') && (
        <div className="invite-banner rate-banner">
          <div className="rate-banner__who">
            <Avatar src={player.photo_url} name={player.full_name} size={48} />
            <div>
              <b>
                {cameByRerate
                  ? `Чи змінився рівень гравця ${player.full_name}?`
                  : hashAction === 'notify'
                    ? 'Налаштування сповіщень у Telegram'
                    : 'Картка гравця'}
              </b>
              <p className="small">
                {cameByRerate
                  ? 'Ви оцінювали цього гравця понад 3 місяці тому. Увійдіть через Telegram — і повернетеся сюди, щоб переоцінити.'
                  : hashAction === 'notify'
                    ? 'Щоб змінити, які сповіщення надсилає бот, увійдіть через Telegram — налаштування відкриються тут же.'
                    : 'Щоб відкрити редактор картки, увійдіть через Telegram — і повернетеся сюди ж.'}
              </p>
            </div>
          </div>
          <TelegramLogin size="medium" />
        </div>
      )}
      {session && !cardOwner && hashAction === 'notify' && (
        <p className="hint">
          Це не ваш профіль — сповіщення налаштовуються у <a href={href.me()}>своєму профілі</a> (кнопка 🔔).
        </p>
      )}

      {/* лише тому, хто цього гравця вже оцінював (RATEREQ-01): переслане посилання іншим — звичайна сторінка */}
      {cameByRerate && session && !isOwner && myPlayer && vote != null && (
        <div className="invite-banner rate-banner">
          <div className="rate-banner__who">
            <Avatar src={player.photo_url} name={player.full_name} size={48} />
            <div>
              <b>Чи змінився рівень гравця {player.full_name}?</b>
              <p className="small">Ви оцінювали понад 3 місяці тому. Змініть оцінку рівня й навичок нижче — або збережіть ту саму, щоб підтвердити.</p>
            </div>
          </div>
          <button
            className="btn btn--primary"
            onClick={() => document.getElementById('vote')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            До оцінки
          </button>
        </div>
      )}

      {/* власник відкрив своє ж посилання — показуємо, що побачать інші (RATEREQ-10) */}
      {cameByRate && isOwner && (
        <p className="notice small">
          Це ваше посилання «Попросити оцінку». Інші гравці побачать тут банер «{player.full_name} просить оцінити рівень» і кнопку
          «Оцінити».
        </p>
      )}
      {cameByRate && !isOwner && (
        <div className="invite-banner rate-banner">
          <div className="rate-banner__who">
            <Avatar src={player.photo_url} name={player.full_name} size={48} />
            <div>
              <b>{ratedNow && skillsDone ? 'Дякуємо за оцінку!' : `${player.full_name} просить оцінити рівень`}</b>
              <p className="small">
                {!session
                  ? 'Оцінювати можуть лише зареєстровані гравці. Увійдіть через Telegram — і повернетеся сюди ж.'
                  : !myPlayer
                    ? 'Щоб оцінювати, створіть свій профіль гравця — це 2 хвилини. Після цього повернемося сюди.'
                    : ratedNow && !skillsDone
                      ? 'Рівень збережено. Тепер оцініть навички — це ще хвилина.'
                      : ratedNow
                        ? 'Тепер попросіть оцінити й вас — що більше оцінок, то точніший рівень.'
                        : vote != null && skillsDone
                          ? 'Ви вже оцінили рівень і навички. Змінити оцінку можна нижче.'
                          : vote != null
                            ? 'Ви вже оцінили рівень. Можна оцінити й навички — це ще хвилина.'
                            : 'Оберіть рівень нижче, а потім оцініть навички — це займе хвилину.'}
              </p>
            </div>
          </div>
          {!session ? (
            <TelegramLogin size="medium" />
          ) : !myPlayer ? (
            <button
              className="btn btn--primary"
              onClick={() => {
                sessionStorage.setItem(RATE_RETURN_KEY, `${player.id}|${Date.now()}`);
                location.hash = href.me();
              }}
            >
              Створити профіль
            </button>
          ) : (ratedNow || vote != null) && skillsDone ? (
            <button className="btn btn--primary" onClick={() => setRateAsk(true)}>
              Попросити оцінку
            </button>
          ) : (
            <button
              className="btn btn--primary"
              onClick={() => document.getElementById(vote != null ? 'rate-skills' : 'vote')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              {vote != null ? 'Оцінити навички' : 'Оцінити'}
            </button>
          )}
        </div>
      )}

      <div className={cardData ? 'hero-row' : undefined}>
      <section className={`card hero${canEdit || isOwner || (!player.owner_id && session) ? ' hero--actions' : ''}`}>
        {cardData && (
          <button type="button" className="hero__mini" onClick={() => setCardOpen(true)} aria-label="Відкрити картку гравця">
            <CardCanvas data={cardData} label={`Картка гравця ${player.full_name}`} />
          </button>
        )}
        <Avatar src={player.photo_url} name={player.full_name} size={132} eager />
        <div className="hero__info">
          {/* кнопки — праворуч від імені; не вміщаються — переносяться під нього, а не лягають поверх (PLAYER-UI-01/02) */}
          <div className="hero__top">
            <div className="hero__id">
              <h1>
                {nameHead(player.full_name)}
                <span className="name-tail">
                  {nameTail(player.full_name)}
                  <RoleBadges badges={player.badges} size={26} />
                </span>
                <PopularCup playerId={player.id} size={28} />
              </h1>
              <p className="muted">
                <a href={telegramUrl(player.telegram)} target="_blank" rel="noreferrer">
                  @{player.telegram}
                </a>
                {player.city && ` · ${regionShort(player.city)}`}
                {player.gender && (
                  <span className="nowrap">
                    {' · '}
                    <GenderMark g={player.gender} />
                  </span>
                )}
                {/* без роду (TEXTS-03) */}
                {player.owner_id ? <span className="tag tag--ok">профіль підтверджено</span> : <span className="tag">додано іншим гравцем</span>}
              </p>
              {player.badges.is_coach && <CoachClubs playerId={player.id} />}
            </div>
            {/* кнопки-іконки праворуч від імені: компактні, тож не лягають поверх імені й лишають місце мініатюрі картки на телефоні; підпис — у підказці */}
            <div className="hero__actions">
              {canEdit && (
                <button type="button" className="btn btn--icon" onClick={() => setEditing(true)} title="Редагувати" aria-label="Редагувати">
                  <Icon name="edit" />
                </button>
              )}
              {isOwner && (
                <button type="button" className="btn btn--icon" onClick={() => setRateAsk(true)} title="Попросити оцінку" aria-label="Попросити оцінку">
                  <Icon name="ask" />
                </button>
              )}
              {!player.owner_id && session && (
                <button type="button" className="btn btn--icon" onClick={() => setInviting(true)} title="Запросити гравця" aria-label="Запросити гравця">
                  <Icon name="invite" />
                </button>
              )}
              {canMakeCard ? (
                <button type="button" className="btn btn--icon" onClick={() => setCardEditing(true)} title={isOwner ? 'Моя картка' : 'Картка гравця'} aria-label={isOwner ? 'Моя картка' : 'Картка гравця'}>
                  <Icon name="card" />
                </button>
              ) : (
                isOwner && (
                  <a className="btn btn--icon btn--locked" href={href.pro()} data-from="card" title="Моя картка — доступна в Pro" aria-label="Моя картка — доступна в Pro">
                    <Icon name="card" />
                    <Icon name="lock" className="btn__lock" />
                  </a>
                )
              )}
              {isOwner && (
                <button type="button" className="btn btn--icon" onClick={() => setNotifyOpen(true)} title="Сповіщення в Telegram" aria-label="Сповіщення в Telegram">
                  <Icon name="bell" />
                </button>
              )}
            </div>
          </div>
          <div className="hero__levels">
            <div>
              <span className="label">Система</span>
              <LevelBadge value={player.system} showExact size="lg" muted={player.system != null && !isConfident(stats)} />
              <span className="muted small">{stats.votes_count ? pluralVotes(stats.votes_count) : 'немає оцінок'}</span>
            </div>
            <div>
              <span className="label">Самооцінка</span>
              <LevelBadge value={player.self_level} size="lg" />
              <span className="muted small">{player.self_level ? levelByValue(player.self_level)?.title : 'не вказана'}</span>
            </div>
          </div>
          {player.system != null && isConfident(stats) && (
            <PlayerRank playerId={player.id} system={player.system} canSee={isOwner || isPro || isSuperAdmin} />
          )}
          {systemLevel && <p className="hero__desc">{systemLevel.description}</p>}
          {isOwner && <ProfileViews playerId={player.id} />}
          {player.system != null && !isConfident(stats) && (
            <p className="hint">Оцінок поки менше {SCORE_CONFIG.MIN_CONFIDENT_VOTES}: підсумок може бути неточним.</p>
          )}
          <FlagsPanel
            playerId={player.id}
            flags={player.flags}
            isAdmin={isAdmin}
            isSuperAdmin={isSuperAdmin}
            isOwner={isOwner}
            seesAdminFlags={isPro || isAdmin}
            mismatch={player.mismatch}
            onChange={load}
          />
        </div>
        {cardStale && (
          <p className="hero__cta hint">
            Фото профілю змінилося — можна оновити картку.{' '}
            <button type="button" className="linklike" onClick={() => setCardEditing(true)}>
              Оновити
            </button>
          </p>
        )}
      </section>
      {cardData && (
        <button type="button" className="hero-card" onClick={() => setCardOpen(true)} aria-label="Відкрити картку гравця">
          <CardCanvas data={cardData} label={`Картка гравця ${player.full_name}`} />
        </button>
      )}
      </div>

      <div className="cols">
        <section className="card" id="vote">
          {/* на своїй сторінці — не «Ваша оцінка» (за себе не голосують, RATE-F-06) */}
          <h2>{isOwner ? 'Оцінки інших гравців' : 'Ваша оцінка'}</h2>
          {voteBlock}
          {voteError && (
            <p className="error small" role="alert">
              {voteError}
            </p>
          )}

          <h3>Розподіл оцінок</h3>
          {/* порожній профіль — текст замість порожнього графіка, що виглядає недовантаженим (GUEST-UI-09) */}
          {!stats.distribution.some((n) => n > 0) ? (
            <p className="muted">Оцінок рівня ще немає.</p>
          ) : (
          <div className="bars">
            {LEVELS.map((l, i) => (
              <div key={l.value} className="bars__col" title={`${l.code}: ${stats.distribution[i] ?? 0}`}>
                <span className="bars__n">{stats.distribution[i] || ''}</span>
                <div className="bars__bar" style={{ height: `${((stats.distribution[i] ?? 0) / maxBar) * 100}%`, background: levelColor(l.value) }} />
                <span className="bars__label">{l.code}</span>
              </div>
            ))}
          </div>
          )}

          <h3>
            Оцінки {!isPro && <span className="pro-tag">PRO</span>}
          </h3>
          {isPro ? (
            voters && voters.length > 0 ? (
              <ul className="voters">
                {voters.map((v) => (
                  <li key={v.voter_telegram}>
                    <span>
                      {v.voter_player_id ? <a href={href.player(v.voter_player_id)}>{v.voter_name}</a> : v.voter_name}
                      <RoleBadges badges={{ is_admin: v.is_admin, is_pro: false }} size={16} />{' '}
                      <span className="muted small">@{v.voter_telegram}</span>
                    </span>
                    <LevelBadge value={v.level} size="sm" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Поки ніхто не оцінював.</p>
            )
          ) : (
            <p className="hint">
              <a href={href.pro()}>Pro</a> показує, хто саме й яку оцінку поставив.
            </p>
          )}
        </section>

        <section className="card">
          <div className="row between">
            <h2>
              Інші сервіси {locked && <span className="pro-tag">PRO</span>}
            </h2>
            {pro && (
              <button className="btn btn--sm" onClick={refresh} disabled={syncing || (!pro.rankedin_id && !pro.dropball_url)}>
                {syncing ? 'Оновлюю…' : '↻ Оновити'}
              </button>
            )}
          </div>
          {pro && <p className="hint">Оновлено: {fmtDate(pro.ext_updated_at)}</p>}
          {locked && (
            <p className="hint">
              Рейтинги з Rankedin, УПФ, Racket ID, PADO, DropBall і запис голосу гравця доступні в <a href={href.pro()}>Pro</a>.
            </p>
          )}
          {syncErrors.map((e) => (
            <p key={e} className="error small">
              {e}
            </p>
          ))}

          <dl className="ratings">
            <Rating
              name="Rankedin"
              link={pro?.rankedin_id ? rankedinProfileUrl(pro.rankedin_id) : null}
              locked={locked}
              has={!!src?.has_rankedin}
              value={fmtNum(pro?.rankedin_skill)}
              sub={pro?.rankedin_fed_skill != null ? `${pro.rankedin_fed_name ?? 'Федерація'}: ${fmtNum(pro.rankedin_fed_skill)}` : pro && !pro.rankedin_id ? "профіль не прив'язано" : null}
              auto
            />
            <Rating
              name="Рейтинг УПФ"
              link={pro?.rankedin_id ? upfRankingUrl(pro.rankedin_name, player.gender) : null}
              locked={locked}
              has={!!src?.has_upf}
              value={pro?.upf_points != null ? `${fmtNum(pro.upf_points, 0)} ${plural(Math.round(pro.upf_points), ['очко', 'очки', 'очок'])}` : '—'}
              sub={
                pro?.upf_points != null
                  ? `місце ${pro.upf_place} · ${upfCategoryLabel(pro.upf_category)}`
                  : pro?.rankedin_id
                    ? 'немає в поточному рейтингу'
                    : pro
                      ? 'потрібен профіль Rankedin'
                      : null
              }
              auto
            />
            <Rating name="Racket ID" locked={locked} has={!!src?.has_racketid} value={fmtNum(pro?.racketid_rating)} />
            <Rating name="PADO" locked={locked} has={!!src?.has_pado} value={fmtNum(pro?.pado_elo, 0)} />
            <Rating name="DropBall" link={pro?.dropball_url} locked={locked} has={!!src?.has_dropball} value={fmtNum(pro?.dropball_rating)} auto />
            <div className="rating">
              <dt>Голос</dt>
              <dd>
                {locked ? (
                  <ProLock has={!!src?.has_voice} />
                ) : pro?.voice_path ? (
                  audio ? (
                    <audio
                      src={audio}
                      controls
                      autoPlay
                      controlsList="nodownload noplaybackrate noremoteplayback"
                      onContextMenu={(e) => e.preventDefault()}
                    />
                  ) : (
                    <button className="btn btn--sm" onClick={playVoice}>
                      ▶ Прослухати
                    </button>
                  )
                ) : (
                  <span className="muted small">не записаний</span>
                )}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <PlayerAnalytics
        player={player}
        voters={voters}
        uid={uid}
        hasOwnProfile={!!myPlayer}
        isOwner={isOwner}
        isPro={isPro}
        isAdmin={isAdmin}
        isSuperAdmin={isSuperAdmin}
        onAskRate={isOwner ? () => setRateAsk(true) : undefined}
        onSkillsVoted={() => {
          setSkillsDone(true);
          if (!cameByRate) return;
          track('rate_request_vote', { what: 'skills' });
          setRatedNow(true);
        }}
      />

      {isSuperAdmin && player.photo_url && (
        <CutoutAdmin playerId={player.id} surname={player.full_name.split(' ')[0]} onChanged={() => void load()} />
      )}

      {inviting && <InviteModal player={player} onClose={() => setInviting(false)} />}
      {rateAsk && (isOwner || myPlayer) && (
        <RateRequestModal player={isOwner ? player : myPlayer!} onClose={() => setRateAsk(false)} />
      )}
      {notifyOpen && <NotifyModal onClose={() => setNotifyOpen(false)} />}

      {cardOpen && cardData && (
        <CardLightbox data={cardData} surname={player.full_name} isOwner={isOwner} onClose={() => setCardOpen(false)} />
      )}
      {cardEditing && (
        <CardEditor
          playerId={player.id}
          title={isOwner ? 'Моя картка' : `Картка гравця — ${player.full_name}`}
          onClose={() => setCardEditing(false)}
          onSaved={() => {
            setCardEditing(false);
            void load();
          }}
        />
      )}

      {editing && (
        <Suspense fallback={null}>
        <PlayerForm
          player={player}
          pro={pro}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
        </Suspense>
      )}
    </div>
  );
}

function Rating(props: { name: string; value: string; sub?: string | null; link?: string | null; auto?: boolean; locked?: boolean; has?: boolean }) {
  const { name, value, sub, link, auto, locked, has } = props;
  return (
    <div className="rating">
      <dt>
        {link && !locked ? (
          <a href={link} target="_blank" rel="noreferrer">
            {name} ↗
          </a>
        ) : (
          name
        )}
        {auto && !locked && <span className="tag">авто</span>}
      </dt>
      <dd>
        {locked ? (
          <ProLock has={has} />
        ) : (
          <>
            <b>{value}</b>
            {sub && <span className="muted small">{sub}</span>}
          </>
        )}
      </dd>
    </div>
  );
}

/** Клуби тренера (#12): лише назви, без адрес. */
function CoachClubs({ playerId }: { playerId: string }) {
  const [clubs, setClubs] = useState<string[] | null>(null);
  useEffect(() => {
    getCoachClubs(playerId)
      .then((c) => setClubs(c.map((x) => x.name)))
      .catch(() => setClubs(null));
  }, [playerId]);
  if (!clubs?.length) return null;
  return (
    <p className="coach-clubs">
      <span className="muted">{clubs.length > 1 ? 'Тренер у клубах:' : 'Тренер у клубі:'}</span> <b>{clubs.join(', ')}</b>
    </p>
  );
}

/** Ім'я без останнього слова (з пробілом у кінці) і останнє слово — його тримаємо разом зі значками ролей. */
function nameHead(name: string) {
  const i = name.trimEnd().lastIndexOf(' ');
  return i < 0 ? '' : name.slice(0, i + 1);
}
function nameTail(name: string) {
  const s = name.trimEnd();
  return s.slice(s.lastIndexOf(' ') + 1);
}

/** Стать: значок ♂/♀ (SVG — однаково на всіх системах, без емодзі) і слово (GUEST-UI-10). */
function GenderMark({ g }: { g: string }) {
  const m = g === 'm';
  return (
    <span className="gender">
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        {m ? (
          <>
            <circle cx="6.5" cy="9.5" r="4.2" />
            <path d="M9.6 6.4 14 2M10 2h4v4" />
          </>
        ) : (
          <>
            <circle cx="8" cy="6" r="4.2" />
            <path d="M8 10.2V15M5.5 12.8h5" />
          </>
        )}
      </svg>
      {m ? 'чоловік' : 'жінка'}
    </span>
  );
}

const ICONS: Record<string, JSX.Element> = {
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  ask: (
    <>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <path d="m12 6.5 1.1 2.3 2.4.3-1.8 1.7.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.7 2.4-.3z" />
    </>
  ),
  invite: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M22 11h-6" />
    </>
  ),
  card: (
    <>
      <rect x="5" y="2.5" width="14" height="19" rx="2.5" />
      <circle cx="12" cy="9.5" r="2.8" />
      <path d="M8.5 17.5h7" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
};

/** Іконка кнопки в шапці профілю (контур, колір — від тексту кнопки). */
function Icon({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
