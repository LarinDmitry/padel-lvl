import { track } from '../lib/analytics';
import { Suspense, lazy, useEffect, useState } from 'react';
import {
  castSkills,
  countComments,
  findPlayer,
  getCategorySkills,
  getLevelHistory,
  getMyComment,
  getMySkillVote,
  getSkills,
  hideComment,
  listComments,
  saveComment,
  type CategorySkills,
  type PlayerComment,
  type SkillsSummary,
  type VoteEvent,
} from '../lib/api';
import { fmtDate, fmtNum, plural } from '../lib/format';
import { LETTERS, letterOf, type Letter } from '../lib/levels';
import { href } from '../lib/router';
import { RANK_MIN_GROUP } from '../lib/score';
import { emptySkills, hasAnySkill, missingSkills, SKILLS, type Skills } from '../lib/skills';
import type { Player, PlayerRow, Voter } from '../lib/types';
import { BlurText } from './BlurText';
import { HistoryChart } from './charts/HistoryChart';
import type { RadarSeries } from './charts/RadarChart';
// Chart.js (~60 КБ) вантажиться лише тоді, коли радар справді потрібен
const RadarChart = lazy(() => import('./charts/RadarChart').then((m) => ({ default: m.RadarChart })));
import { StripPlot } from './charts/StripPlot';
import { SkillsEditor } from './SkillsEditor';

interface Props {
  player: PlayerRow;
  voters: Voter[] | null;
  uid: string | undefined;
  hasOwnProfile: boolean;
  isOwner: boolean;
  isPro: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  /** викликається, коли користувач зберіг оцінку навичок */
  onSkillsVoted?: () => void;
  /** власнику: відкрити «Попросити оцінку» */
  onAskRate?: () => void;
}

/** Аналітика на картці: історія рівня, оцінки проти самооцінки, навички, відгуки. Графіки — Pro. */
export function PlayerAnalytics(props: Props) {
  const { player, voters, uid, hasOwnProfile, isOwner, isPro, isAdmin, isSuperAdmin, onSkillsVoted, onAskRate } = props;
  const canRate = !!uid && hasOwnProfile && !isOwner;

  return (
    <div className="analytics">
      {isPro ? (
        <>
          <section className="card">
            <h2>Історія рівня</h2>
            <HistoryBlock playerId={player.id} />
          </section>
          <section className="card">
            <h2>Оцінка системи проти оточуючих</h2>
            {voters ? (
              <StripPlot votes={voters.map((v) => v.level)} self={player.self_level} system={player.system} />
            ) : (
              <p className="muted">Завантаження…</p>
            )}
          </section>
        </>
      ) : (
        <section className="card analytics__teaser">
          <h2>
            Аналітика <span className="pro-tag">PRO</span>
          </h2>
          <p className="hint">
            У <a href={href.pro()}>Pro</a>: як змінювався рівень гравця, наскільки його самооцінка збігається з оцінками інших,
            радар навичок із порівнянням з іншими гравцями та відгуки.
          </p>
        </section>
      )}

      <section className="card" id="rate-skills">
        <h2>
          Навички {!isPro && <span className="pro-tag">PRO</span>}
        </h2>
        {isPro && <SkillsBlock player={player} onAskRate={onAskRate} />}
        {canRate && (
          <div className="skills-rate">
            <RateSkills playerId={player.id} uid={uid!} onVoted={onSkillsVoted} />
          </div>
        )}
        {isOwner && (
          <p className="hint">
            Свої навички вкажіть у редагуванні профілю.
            {!isPro && (
              <>
                {' '}
                Як вас оцінюють інші, порівняння із середнім вашої категорії й що варто підтягнути — у <a href={href.pro()}>Pro</a>.
              </>
            )}
          </p>
        )}
        {!uid && !isPro && <p className="hint">Увійдіть, щоб оцінити навички гравця.</p>}
      </section>

      <section className="card">
        <Comments playerId={player.id} uid={uid} canWrite={canRate} canRead={isPro || isAdmin} canHide={isSuperAdmin} />
      </section>
    </div>
  );
}

function HistoryBlock({ playerId }: { playerId: string }) {
  const [events, setEvents] = useState<VoteEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getLevelHistory(playerId)
      .then(setEvents)
      .catch((e) => setError((e as Error).message));
  }, [playerId]);
  if (error) return <p className="error small">{error}</p>;
  if (!events) return <p className="muted">Завантаження…</p>;
  return <HistoryChart events={events} />;
}

type CatMode = 'own' | 'next' | 'none';

/**
 * Радар: середні оцінки інших, самооцінка, середнє категорії (ідея 3) й (за бажанням) інший гравець.
 * Під радаром — «Що підтягнути»: найбільші відставання від середнього наступної букви й сильна сторона.
 */
function SkillsBlock({ player, onAskRate }: { player: PlayerRow; onAskRate?: () => void }) {
  const [summary, setSummary] = useState<SkillsSummary | null>(null);
  const [cats, setCats] = useState<Map<Letter, CategorySkills> | null>(null);
  const [catMode, setCatMode] = useState<CatMode>('own');
  const [compare, setCompare] = useState<{ player: Player; skills: SkillsSummary } | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Player[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSkills(player.id)
      .then(setSummary)
      .catch((e) => setError((e as Error).message));
    getCategorySkills()
      .then(setCats)
      .catch(() => setCats(new Map()));
  }, [player.id]);

  const search = async () => {
    setError(null);
    try {
      setFound((await findPlayer(query)).filter((p) => p.id !== player.id));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const pick = async (p: Player) => {
    try {
      setCompare({ player: p, skills: await getSkills(p.id) });
      track('skills_compare');
      setFound(null);
      setQuery('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (error) return <p className="error small">{error}</p>;
  if (!summary) return <p className="muted">Завантаження…</p>;

  const series: RadarSeries[] = [
    { name: `Оцінки інших (${summary.votes})`, slot: 1, values: summary.others },
    { name: 'Самооцінка', slot: 2, values: summary.self },
  ];
  if (compare) {
    const other = hasAnySkill(compare.skills.others) ? compare.skills.others : compare.skills.self;
    series.push({ name: compare.player.full_name, slot: 3, values: other });
  }
  const nothing = !hasAnySkill(summary.others) && !hasAnySkill(summary.self);

  // категорія гравця — буква рівня системи; «наступна» для A — сама A
  const letter = letterOf(player.system);
  const nextLetter = letter ? LETTERS[Math.min(LETTERS.length - 1, LETTERS.indexOf(letter) + 1)] : null;
  const enough = (l: Letter | null) => {
    const c = l ? cats?.get(l) : undefined;
    return c && c.players >= RANK_MIN_GROUP ? c : null;
  };
  const catLetter = catMode === 'own' ? letter : catMode === 'next' ? nextLetter : null;
  const cat = enough(catLetter);
  if (catLetter && cat) series.push({ name: `Середнє ${catLetter} (${cat.players} ${plural(cat.players, ['гравець', 'гравці', 'гравців'])})`, slot: 4, dashed: true, values: cat.skills });

  return (
    <>
      {letter && cats && (
        <div className="cat-compare">
          <span className="muted small">Порівняти із середнім:</span>
          <div className="seg" role="group" aria-label="Порівняти із середнім категорії">
            <button type="button" className={catMode === 'own' ? 'is-on' : ''} onClick={() => setCatMode('own')}>
              {letter}
            </button>
            {nextLetter !== letter && (
              <button type="button" className={catMode === 'next' ? 'is-on' : ''} onClick={() => setCatMode('next')}>
                {nextLetter}
              </button>
            )}
            <button type="button" className={catMode === 'none' ? 'is-on' : ''} onClick={() => setCatMode('none')}>
              ні
            </button>
          </div>
        </div>
      )}
      {catLetter && cats && !cat && <p className="hint small">{fewPlayers(catLetter, cats.get(catLetter)?.players ?? 0)}</p>}
      {nothing ? (
        <p className="hint">
          Навички ще ніхто не оцінював.
          {onAskRate && (
            <>
              {' '}
              <button type="button" className="linklike" onClick={onAskRate}>
                Попросіть партнерів оцінити ваші навички
              </button>
            </>
          )}
        </p>
      ) : (
        <Suspense fallback={<p className="muted">Завантаження графіка…</p>}>
          <RadarChart series={series} />
        </Suspense>
      )}
      {/* підпис над полем, а плейсхолдер короткий — на телефоні не обрізається (PLAYER-UI-09) */}
      <label className="label compare-label" htmlFor="compare-query">
        Порівняти з гравцем
      </label>
      <div className="compare-search">
        <input
          id="compare-query"
          value={query}
          disabled={nothing}
          placeholder="Прізвище або @нік"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button className="btn" onClick={search} disabled={nothing || query.trim().length < 2}>
          Знайти
        </button>
        {compare && (
          <button className="btn btn--ghost" onClick={() => setCompare(null)}>
            Прибрати
          </button>
        )}
      </div>
      {nothing && <p className="hint small">Порівняння стане доступним, коли навички гравця оцінять.</p>}
      {found && found.length === 0 && <p className="hint">Нікого не знайшли.</p>}
      {found && found.length > 0 && (
        <ul className="compare-list">
          {found.map((p) => (
            <li key={p.id}>
              <button onClick={() => pick(p)}>
                {p.full_name} <span className="muted small">@{p.telegram}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {compare && !hasAnySkill(compare.skills.others) && !hasAnySkill(compare.skills.self) && (
        <p className="hint">У {compare.player.full_name} навички ще не оцінені.</p>
      )}
      {letter && nextLetter && cats && (
        <Improve
          mine={summary.others}
          votes={summary.votes}
          target={nextLetter}
          same={nextLetter === letter}
          cats={cats}
          enough={enough}
          onAskRate={onAskRate}
        />
      )}
    </>
  );
}

const fewPlayers = (l: Letter, n: number) =>
  `Замало даних для середнього ${l}: потрібно щонайменше ${RANK_MIN_GROUP} рейтингових гравці ${l} з оцінками навичок (≥ 2 оцінки), зараз ${n}.`;

/** «Що підтягнути до B»: 2–3 найбільші відставання від середнього наступної букви + сильна сторона. */
function Improve(props: {
  mine: Skills;
  votes: number;
  target: Letter;
  same: boolean;
  cats: Map<Letter, CategorySkills>;
  enough: (l: Letter | null) => CategorySkills | null;
  onAskRate?: () => void;
}) {
  const { mine, votes, target, same, cats, enough, onAskRate } = props;
  const title = same ? `Що підтягнути до середнього ${target}` : `Що підтягнути до ${target}`;
  const goal = enough(target);

  if (!hasAnySkill(mine) || votes === 0) {
    return (
      <div className="improve">
        <h3>{title}</h3>
        <p className="hint">
          Порада з'явиться, коли навички оцінять інші гравці.{' '}
          {onAskRate && (
            <button type="button" className="linklike" onClick={onAskRate}>
              Попросити оцінку
            </button>
          )}
        </p>
      </div>
    );
  }
  if (!goal) {
    return (
      <div className="improve">
        <h3>{title}</h3>
        <p className="hint">{fewPlayers(target, cats.get(target)?.players ?? 0)}</p>
      </div>
    );
  }

  const gaps = SKILLS.flatMap(({ key, label }) => {
    const m = mine[key];
    const g = goal.skills[key];
    return m != null && g != null && g - m >= 0.1 ? [{ label, mine: m, goal: g }] : [];
  })
    .sort((a, b) => b.goal - b.mine - (a.goal - a.mine))
    .slice(0, 3);

  // сильна сторона — найвища навичка; «на рівні X» — найсильніша буква, чиє середнє вона вже не нижча
  const best = SKILLS.flatMap(({ key, label }) => {
    const v = mine[key];
    return v != null ? [{ key, label, v }] : [];
  })
    .sort((a, b) => b.v - a.v)[0];
  const bestLevel = best
    ? [...LETTERS].reverse().find((l) => {
        const c = enough(l);
        return c && c.skills[best.key] != null && best.v >= c.skills[best.key]!;
      })
    : undefined;

  return (
    <div className="improve">
      <h3>{title}</h3>
      {gaps.length > 0 ? (
        <ul>
          {gaps.map((g) => (
            <li key={g.label}>
              <b>{g.label}:</b> {fmtNum(g.mine, 1)} проти {fmtNum(g.goal, 1)} у {target}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">За всіма навичками вже на рівні середнього {target} або вище.</p>
      )}
      {best && (
        <p className="improve__strong small">
          <b>Сильна сторона:</b> {best.label}, {fmtNum(best.v, 1)}
          {bestLevel && ` — на рівні середнього ${bestLevel}`}
        </p>
      )}
      <p className="hint small">Порівнюємо середні оцінки інших гравців із середнім рейтингових гравців категорії {target}.</p>
    </div>
  );
}

/** Оцінка навичок іншого гравця (доступна всім зареєстрованим). */
function RateSkills({ playerId, uid, onVoted }: { playerId: string; uid: string; onVoted?: () => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<Skills>(emptySkills());
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMySkillVote(playerId, uid).then((s) => {
      if (s) {
        setValue({ attack: s.attack, defense: s.defense, technique: s.technique, tactics: s.tactics, speed: s.speed, mental: s.mental });
        setSaved(true);
      }
    });
  }, [playerId, uid]);

  const save = async (v: Skills) => {
    setBusy(true);
    setError(null);
    try {
      await castSkills(playerId, v);
      setSaved(hasAnySkill(v));
      setOpen(false);
      if (hasAnySkill(v)) onVoted?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="row gap">
        <button className="btn btn--sm" onClick={() => setOpen(true)}>
          {saved ? 'Змінити мою оцінку навичок' : 'Оцінити навички'}
        </button>
        {saved && <span className="muted small">✓ ваша оцінка збережена</span>}
      </div>
    );
  }
  return (
    <div className="stack">
      <SkillsEditor value={value} onChange={setValue} />
      {missingSkills(value) > 0 && <p className="hint small">Оцініть усі шість навичок — залишилось {missingSkills(value)}.</p>}
      {error && <p className="error small">{error}</p>}
      <div className="row gap">
        <button
          className="btn btn--primary btn--sm"
          disabled={busy || missingSkills(value) > 0}
          title={missingSkills(value) > 0 ? 'Спочатку оцініть усі навички' : undefined}
          onClick={() => save(value)}
        >
          Зберегти
        </button>
        {saved && (
          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => save(emptySkills()).then(() => setValue(emptySkills()))}>
            Відкликати
          </button>
        )}
        <button className="btn btn--sm" onClick={() => setOpen(false)}>
          Скасувати
        </button>
      </div>
    </div>
  );
}

function Comments({ playerId, uid, canWrite, canRead, canHide }: { playerId: string; uid?: string; canWrite: boolean; canRead: boolean; canHide: boolean }) {
  const [list, setList] = useState<PlayerComment[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (canRead) setList(await listComments(playerId).catch(() => []));
    else setTotal(await countComments(playerId).catch(() => null));
    if (uid && canWrite) {
      const m = await getMyComment(playerId, uid);
      setMine(m);
      setDraft(m ?? '');
    }
  };
  useEffect(() => {
    void load();
  }, [playerId, uid, canRead, canWrite]);

  const save = async (body: string) => {
    setBusy(true);
    setError(null);
    try {
      await saveComment(playerId, body);
      setEditing(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const count = canRead ? list?.length ?? null : total;
  // для Free: скільки відгуків залишили інші (свій він і так бачить)
  const others = total == null ? 0 : Math.max(0, total - (mine != null ? 1 : 0));

  return (
    <>
      <h2>
        Відгуки {!canRead && <span className="pro-tag">PRO</span>}
        {count != null && count > 0 && <span className="comments-count">{count}</span>}
      </h2>
      {canWrite &&
        (editing || mine == null ? (
          <div className="comment">
            <textarea
              value={draft}
              maxLength={500}
              placeholder="Як грає цей гравець? Наприклад: «Сильний біля сітки, але ментально нестабільний»"
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="row between">
              <span className="muted small">{draft.length}/500 · нецензурні слова буде приховано</span>
              <div className="row gap">
                {mine != null && (
                  <button className="btn btn--sm" onClick={() => setEditing(false)}>
                    Скасувати
                  </button>
                )}
                <button className="btn btn--primary btn--sm" disabled={busy || draft.trim().length < 3} onClick={() => save(draft)}>
                  {mine == null ? 'Залишити відгук' : 'Зберегти'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          !canRead && (
            <div className="comment">
              <span className="muted small">Ваш відгук</span>
              <p>
                <BlurText text={mine} />
              </p>
              <div className="row gap">
                <button className="btn btn--sm" onClick={() => setEditing(true)}>
                  Редагувати
                </button>
                <ConfirmDelete disabled={busy} onConfirm={() => save('')} />
              </div>
            </div>
          )
        ))}
      {error && <p className="error small">{error}</p>}
      {!canRead && total != null && (
        <div className="comments-teaser">
          {others > 0 &&
            FAKE_COMMENTS.slice(0, Math.min(others, FAKE_COMMENTS.length)).map((t, i) => (
              <p key={i} className="comments-teaser__fake" aria-hidden>
                {t}
              </p>
            ))}
          <div className="comments-teaser__cta">
            <span className="small">
              {others > 0 ? (
                <>
                  Інші гравці залишили про нього <b>{others}</b> {plural(others, ['відгук', 'відгуки', 'відгуків'])}. Прочитати їх
                  можна в <a href={href.pro()}>Pro</a>.
                </>
              ) : (
                <>
                  Відгуків від інших гравців поки немає. Коли вони з'являться, прочитати їх можна буде в <a href={href.pro()}>Pro</a>.
                </>
              )}
            </span>
            {others > 0 && (
              <a className="btn btn--primary btn--sm" href={href.pro()}>
                Оформити Pro
              </a>
            )}
          </div>
        </div>
      )}
      {canRead && list && list.length === 0 && <p className="hint">Відгуків поки немає.</p>}
      {canRead &&
        list?.map((c) => (
          <div key={c.id} className={`comment${c.hidden ? ' comment--hidden' : ''}`}>
            <div className="row between comment__head">
              <span className="comment__who">
                {c.author_player_id ? <a href={href.player(c.author_player_id)}>{c.author_name}</a> : <b>{c.author_name}</b>}{' '}
                <span className="muted small">
                  @{c.author_telegram} · <span className="nowrap">{fmtDate(c.updated_at, false)}</span>
                  {c.hidden && ' · приховано модератором'}
                </span>
              </span>
              <span className="row gap">
                {c.mine && !editing && (
                  <>
                    <button className="btn btn--sm btn--ghost" onClick={() => setEditing(true)}>
                      Редагувати
                    </button>
                    <ConfirmDelete disabled={busy} onConfirm={() => save('')} />
                  </>
                )}
                {canHide && !c.mine && (
                  <button
                    className="btn btn--sm btn--ghost"
                    onClick={() =>
                      hideComment(c.id, !c.hidden)
                        .then(load)
                        .catch((e) => setError((e as Error).message))
                    }
                  >
                    {c.hidden ? 'Показати' : 'Приховати'}
                  </button>
                )}
              </span>
            </div>
            <p>
              <BlurText text={c.body} />
            </p>
          </div>
        ))}
    </>
  );
}

// Розмиті «заглушки» замість тексту відгуків: справжній текст Free-користувачу не передається.
const FAKE_COMMENTS = [
  'Сильний біля сітки, добре читає гру суперника й рідко помиляється на прийомі.',
  'Стабільний у захисті, але в атаці інколи поспішає з ударом.',
  'Приємний партнер, грає тактично й підказує під час розіграшу.',
];

/** «Видалити» в два кроки: щоб відгук не зник від випадкового кліку. */
function ConfirmDelete({ disabled, onConfirm }: { disabled: boolean; onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <button className="btn btn--sm btn--ghost" disabled={disabled} onClick={() => setAsk(true)}>
        Видалити
      </button>
    );
  return (
    <span className="row gap confirm-inline">
      <span className="small">Видалити відгук?</span>
      <button className="btn btn--sm btn--danger" disabled={disabled} onClick={onConfirm}>
        Так
      </button>
      <button className="btn btn--sm" onClick={() => setAsk(false)}>
        Ні
      </button>
    </span>
  );
}
