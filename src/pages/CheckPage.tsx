import { track } from '../lib/analytics';
import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { TelegramLogin } from '../components/TelegramLogin';
import { FlagCell } from '../components/Flags';
import { LevelBadge } from '../components/LevelBadge';
import { listPlayers } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtNum, plural } from '../lib/format';
import { LEVELS, levelByValue } from '../lib/levels';
import { foldName } from '../lib/names';
import { href } from '../lib/router';
import { isConfident } from '../lib/score';
import type { PlayerRow } from '../lib/types';

// Перевірка заявок на турнір: організатор вибирає категорію й вставляє список (гравець або пара в рядку).

type Verdict = 'ok' | 'above' | 'below' | 'unknown';

interface Match {
  query: string;
  player: PlayerRow | null;
  candidates: PlayerRow[];
  level: number | null;
  bySelf: boolean;
}

const norm = (s: string) =>
  foldName(s)
    .replace(/[^\p{L}\p{N}@_\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

function findOne(query: string, players: PlayerRow[]): Match {
  const q = query.trim();
  const nick = q.match(/(?:t\.me\/|@)([a-z0-9_]{3,})/i)?.[1]?.toLowerCase();
  let candidates: PlayerRow[];
  if (nick) {
    candidates = players.filter((p) => p.telegram.toLowerCase() === nick);
  } else {
    const tokens = norm(q);
    candidates = tokens.length
      ? players.filter((p) => {
          const words = norm(p.full_name);
          return tokens.every((t) => words.some((w) => w.startsWith(t)));
        })
      : [];
  }
  const player = candidates.length === 1 ? candidates[0] : null;
  let level: number | null = null;
  let bySelf = false;
  if (player) {
    if (player.system != null && isConfident(player.stats)) level = player.system;
    else if (player.self_level != null) {
      level = player.self_level;
      bySelf = true;
    } else level = player.system;
  }
  return { query: q, player, candidates, level, bySelf };
}

function verdictOf(level: number | null, category: number): Verdict {
  if (level == null) return 'unknown';
  const r = Math.round(level);
  if (r > category) return 'above';
  if (r < category - 1) return 'below';
  return 'ok';
}

const VERDICT: Record<Verdict, { icon: string; label: string }> = {
  ok: { icon: '✓', label: 'Відповідає' },
  above: { icon: '▲', label: 'Вище категорії' },
  below: { icon: '▼', label: 'Нижче категорії' },
  unknown: { icon: '?', label: 'Немає даних' },
};

/** Висновок для пари (CHECK-06): той самий, що для гравця, але словами про пару. */
const PAIR_VERDICT: Record<Verdict, string> = {
  ok: 'пара відповідає',
  above: 'пара вище категорії',
  below: 'пара нижче категорії',
  unknown: '',
};

/** Ключ для пошуку повторів: гравець, а для ненайдених — текст рядка без регістру й розділових знаків. */
const dupKey = (m: Match) => (m.player ? m.player.id : `q:${norm(m.query).join(' ')}`);

/** «на 3 рівні» — на скільки сходинок D…A гравець вище чи нижче категорії (CHECK-12). */
const steps = (n: number) => `${n} ${plural(n, ['рівень', 'рівні', 'рівнів'])}`;

const SAMPLE = `@larin_dmytro / Тетерук
Приліпкін + Чорний
Петренко Іван`;

// Підказка формату в порожньому полі (CHECK-04): кома, «і»/«та» й табуляція як роздільники не працюють.
const PLACEHOLDER = `Один рядок — один гравець або пара, наприклад:
Іваненко / Петренко
@nick1 + @nick2
Коваленко Олег`;

/** Перевірка заявок — функція Pro. */
export function CheckPage() {
  const { session, isPro, loading } = useAuth();
  if (loading) return <p className="muted page">Завантаження…</p>;
  if (!isPro)
    return (
      <div className="page narrow">
        <h1>
          Перевірка заявок <span className="pro-tag">PRO</span>
        </h1>
        <p>
          Вставте список заявлених пар і оберіть категорію турніру — сервіс знайде кожного гравця в базі й покаже, чий рівень
          від спільноти вищий або нижчий за категорію, хто має позначки й хто заявлений кілька разів.
        </p>
        {!session && <p className="hint">Спочатку увійдіть через Telegram.</p>}
        {!session && <TelegramLogin />}
        {session && (
          <a className="btn btn--primary" href={href.pro()}>
            Оформити Pro
          </a>
        )}
        <CheckDemo />
      </div>
    );
  return <CheckTool />;
}

/** Приклад результату для тих, у кого ще немає Pro: видно, що саме дає перевірка (CHECK-17). Імена вигадані. */
const DEMO: { name: string; level: number; verdict: Verdict; note?: string; self?: boolean }[][] = [
  [
    { name: 'Іваненко Олег', level: 4, verdict: 'ok' },
    { name: 'Петренко Андрій', level: 4, verdict: 'ok', self: true },
  ],
  [
    { name: 'Коваль Максим', level: 7, verdict: 'above', note: 'на 3 рівні' },
    { name: 'Мельник Ігор', level: 3, verdict: 'ok', note: '' },
  ],
  [
    { name: 'Шевчук Денис', level: 1, verdict: 'below', note: 'на 3 рівні' },
    { name: 'Іваненко Олег', level: 4, verdict: 'ok', note: 'заявлений кілька разів' },
  ],
];

function CheckDemo() {
  return (
    <figure className="check-demo" aria-label="Приклад результату перевірки">
      <figcaption className="muted small">Приклад результату для турніру категорії C (імена вигадані):</figcaption>
      <div className="table-wrap">
        <table className="players check-table">
          <thead>
            <tr>
              <th>Гравець</th>
              <th>Висновок</th>
            </tr>
          </thead>
          <tbody>
            {DEMO.map((pair, i) =>
              pair.map((m, j) => (
                <tr key={`${i}-${j}`} className={`no-hover${j === pair.length - 1 ? ' pair-end' : ''}`}>
                  <td className="check-player">
                    <span className="row gap">
                      <LevelBadge value={m.level} size="sm" />
                      <span>
                        {m.name}
                        {m.self && <span className="muted small"> · самооцінка</span>}
                        {m.note && m.verdict === 'ok' && <span className="verdict verdict--above small block">{m.note}</span>}
                      </span>
                    </span>
                  </td>
                  <td className="check-verdict">
                    <span className={`verdict verdict--${m.verdict}`}>
                      {VERDICT[m.verdict].icon} {VERDICT[m.verdict].label}
                      {m.verdict !== 'ok' && m.note && ` ${m.note}`}
                    </span>
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function CheckTool() {
  const { session } = useAuth();
  const [players, setPlayers] = useState<PlayerRow[] | null>(null);
  const [category, setCategory] = useState(4);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listPlayers(!!session)
      .then(setPlayers)
      .catch((e) => setError((e as Error).message));
  }, [session]);

  const rows = useMemo(() => {
    if (!players) return [];
    return text
      .split('\n')
      // номер заявки «1.», «2)» або просто «3 » на початку рядка відкидаємо (CHECK-10)
      .map((l) => l.replace(/^\s*\d+(?:[.)]\s*|\s+)/, '').trim())
      .filter(Boolean)
      .map((line) => line.replace(/(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//gi, '@').split(/\s*[\/+&;]\s*|\s+[—–-]\s+/).filter(Boolean).slice(0, 6).map((q) => findOne(q, players)));
  }, [text, players]);

  // аналітика: одна «перевірка» після паузи в наборі тексту
  useEffect(() => {
    if (!rows.length) return;
    const t = setTimeout(() => track('check_run', { lines: rows.length, category }), 2500);
    return () => clearTimeout(t);
  }, [rows.length, category]);

  const summary = useMemo(() => {
    const all = rows.flat();
    const count = (v: Verdict) => all.filter((m) => m.player && verdictOf(m.level, category) === v).length;
    // повтори — і серед знайдених (за гравцем), і серед ненайдених (за текстом рядка, CHECK-11)
    const seen = new Map<string, number>();
    for (const m of all) seen.set(dupKey(m), (seen.get(dupKey(m)) ?? 0) + 1);
    const dups = new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
    const ambiguous = all.filter((m) => !m.player && m.candidates.length > 1).length;
    return {
      total: all.length,
      above: count('above'),
      below: count('below'),
      ok: count('ok'),
      ambiguous,
      missing: all.filter((m) => !m.player).length - ambiguous,
      dups,
    };
  }, [rows, category]);

  const cat = levelByValue(category)!;

  return (
    <div className="page">
      <h1>Перевірка заявок на турнір</h1>
      <p className="hint">
        Оберіть категорію турніру та вставте список заявок: один рядок — один гравець або пара. Гравців у парі розділяйте «/», «+», «&amp;» (можна без пробілів) або
        «—» з пробілами; кома, «і» та «та» роздільниками не вважаються. Можна писати прізвище та ім'я, @нік у Telegram або посилання t.me. Рівень береться із системи, а якщо оцінок ще мало — із
        самооцінки (позначено).
      </p>

      <div className="check-form">
        <label className="stack">
          <span className="muted small">Категорія турніру</span>
          <select value={category} onChange={(e) => setCategory(Number(e.target.value))}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.code} — {l.title}
              </option>
            ))}
          </select>
        </label>
        <label className="stack check-form__list">
          <span className="muted small">Заявки</span>
          <textarea value={text} rows={6} placeholder={PLACEHOLDER} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
      {!text && (
        <button className="btn btn--sm" onClick={() => setText(SAMPLE)}>
          Вставити приклад
        </button>
      )}

      {error && <p className="error">{error}</p>}
      {!players && !error && <p className="muted">Завантаження бази гравців…</p>}

      {rows.length > 0 && (
        <>
          <p className="check-summary">
            Гравців: <b>{summary.total}</b> · <span className="verdict verdict--ok">✓ {summary.ok}</span> ·{' '}
            <span className="verdict verdict--above">▲ вище {cat.code}: {summary.above}</span> ·{' '}
            <span className="verdict verdict--below">▼ нижче: {summary.below}</span>
            {summary.ambiguous > 0 && <> · кілька збігів: {summary.ambiguous}</>} · не знайдено: {summary.missing}
            {summary.dups.size > 0 && (
              <>
                {' '}
                · <span className="verdict verdict--above">повторюються: {summary.dups.size}</span>
              </>
            )}
          </p>
          <div className="table-wrap">
            <table className="players check-table">
              <thead>
                <tr>
                  <th className="check-num">#</th>
                  <th>Гравець</th>
                  <th>Рівень</th>
                  <th>Висновок</th>
                  <th>Пара</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((pair, i) => {
                  const levels = pair.map((m) => m.level).filter((v): v is number => v != null);
                  const pairAvg = pair.length === 2 && levels.length === 2 ? (levels[0] + levels[1]) / 2 : null;
                  const pairVerdict = pairAvg == null ? null : verdictOf(pairAvg, category);
                  return pair.map((m, j) => {
                    const v = m.player ? verdictOf(m.level, category) : 'unknown';
                    return (
                      <tr key={`${i}-${j}`} className={`no-hover${j === pair.length - 1 ? ' pair-end' : ''}`}>
                        {j === 0 && (
                          <td rowSpan={pair.length} className="muted check-num">
                            {i + 1}
                          </td>
                        )}
                        <td className="check-player">
                          {m.player ? (
                            <div className="player-cell">
                              <Avatar src={m.player.photo_url} name={m.player.full_name} size={32} />
                              <div>
                                <a href={href.player(m.player.id)}>{m.player.full_name}</a>
                                <div className="muted small">
                                  @{m.player.telegram}
                                  {summary.dups.has(dupKey(m)) && <span className="verdict verdict--above"> · заявлений кілька разів</span>}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <span>
                              {m.query}{' '}
                              <span className="muted small">
                                {m.candidates.length > 1 ? (
                                  <>
                                    · кілька збігів — уточніть ім'я або @нік:{' '}
                                    {m.candidates.slice(0, 4).map((c, k) => (
                                      <a key={c.id} href={href.player(c.id)}>
                                        {k > 0 && ', '}
                                        {c.full_name}
                                      </a>
                                    ))}
                                    {m.candidates.length > 4 && ` і ще ${m.candidates.length - 4}`}
                                  </>
                                ) : (
                                  '· немає в базі'
                                )}
                                {summary.dups.has(dupKey(m)) && <span className="verdict verdict--above"> · заявлений кілька разів</span>}
                              </span>
                            </span>
                          )}
                        </td>
                        <td>
                          {m.player && (
                            <span className="row gap">
                              <LevelBadge value={m.level} size="sm" />
                              {m.bySelf && <span className="muted small">самооцінка</span>}
                              <FlagCell flags={m.player.flags} mismatch={m.player.mismatch} />
                            </span>
                          )}
                        </td>
                        <td className="check-verdict">
                          <span className={`verdict verdict--${v}`}>
                            {VERDICT[v].icon} {m.player ? VERDICT[v].label : m.candidates.length > 1 ? 'Кілька збігів' : 'Не знайдено'}
                            {m.level != null && v === 'above' && ` на ${steps(Math.round(m.level) - category)}`}
                            {m.level != null && v === 'below' && ` на ${steps(category - Math.round(m.level))}`}
                          </span>
                        </td>
                        {j === 0 && (
                          <td rowSpan={pair.length}>
                            {pair.length > 2 && <span className="verdict verdict--above small">у рядку {pair.length} гравці — перевірте пару</span>}
                            {pairAvg != null && pairVerdict && (
                              <span className="row gap" title={`Середній індекс пари ${fmtNum(pairAvg, 1)} (D = 1 … A = 9)`}>
                                <LevelBadge value={pairAvg} size="sm" showExact />
                                <span className={`verdict verdict--${pairVerdict} small`}>
                                  {VERDICT[pairVerdict].icon} {PAIR_VERDICT[pairVerdict]}
                                </span>
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">
            «Вище категорії» — рівень гравця вищий за {cat.code}. «Нижче категорії» — на два й більше рівні нижче, такий гравець
            може бути новачком для цього турніру. «Пара» — середній рівень двох гравців; число — індекс рівня (D = 1 … A = 9), як
            у списку гравців. Щит у колонці рівня — позначка про розбіжність самооцінки.
          </p>
        </>
      )}
    </div>
  );
}
