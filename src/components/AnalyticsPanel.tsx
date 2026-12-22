import { useEffect, useState } from 'react';
import { getAnalytics, getBotStats, getCardShareStats, type AnalyticsSummary, type AnalyticsDay, type BotStats, type CardShareStats } from '../lib/api';
import { href } from '../lib/router';
import { fmtNum } from '../lib/format';

// Панель аналітики суперадміна: відвідувачі, активність, воронка Pro, популярні сторінки й гравці.

const ROUTE_LABELS: Record<string, string> = {
  players: 'Список гравців',
  player: 'Картка гравця',
  me: 'Мій профіль',
  levels: 'Рівні',
  pro: 'Pro',
  check: 'Перевірка заявок',
  popular: 'Популярні',
  partners: 'Пошук партнера',
  rank: 'Місце в рейтингу',
  profile_views: 'Перегляди профілю',
  about: 'Про проєкт',
  notfound: 'Сторінку не знайдено',
  moderation: 'Модерація',
  superadmin: 'Суперадмін',
  menu: 'Меню',
  card: 'Картка гравця',
  tg: 'Повідомлення бота',
};
const ACTION_LABELS: Record<string, string> = {
  pro_cta: 'Клік на посилання Pro',
  partner_search: 'Підбір партнера',
  pay_start: 'Почали оплату',
  login: 'Вхід через Telegram',
  invite_open: 'Перейшли за запрошенням',
  invite_share: 'Поділились запрошенням',
  check_run: 'Перевірили список заявок',
  skills_compare: 'Порівняли навички',
  search: 'Пошук гравця',
  card_open: 'Відкрили вікно картки',
  card_save: 'Зберегли картку',
  card_view: 'Переглянули картку',
  card_share: 'Поділилися карткою',
  rate_request_share: 'Попросили оцінку',
  rate_request_open: 'Відкрили прохання оцінити',
  rate_request_login: 'Увійшли з прохання',
  rate_request_profile_created: 'Створили профіль з прохання',
  rate_request_vote: 'Оцінили за проханням',
  popular_open: 'Перемикали фільтри «Популярних»',
  rerate_open: 'Відкрили переоцінку з бота',
};
const BOT_CMD_LABELS: Record<string, string> = {
  lvl: '/lvl — пошук гравця',
  check: '/check — перевірка заявок',
  limit: 'Відкинуто лімітом',
  rerate_prompt: 'Нагадування про переоцінку',
  rerate_keep: 'Переоцінка: «Без змін»',
  rerate_skip: 'Переоцінка: «Не граємо»',
  match_start: 'Прогноз матчу: запущено (знайдено — гравців у базі)',
  match_vote: 'Прогноз матчу: голоси',
  match_poster: 'Прогноз матчу: постер (знайдено — надіслано)',
};
const CHAT_LABELS: Record<string, string> = { private: 'особисті', group: 'група', supergroup: 'група' };
const ROLE_LABELS: Record<string, string> = {
  guest: 'Гості',
  free: 'Free',
  pro: 'Pro',
  admin: 'Адміни',
  super: 'Суперадмін',
};

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('uk-UA');
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const dayLabel = (d: string) => {
  const [, m, day] = d.split('-');
  return `${day}.${m}`;
};

export function AnalyticsPanel() {
  // період і «враховувати суперадмінів» пам'ятаються між відкриттями (SUPER-B-07)
  const [days, setDaysRaw] = useState(() => Number(localStorage.getItem('padel-lvl:an-days')) || 30);
  const [internal, setInternalRaw] = useState(() => localStorage.getItem('padel-lvl:an-internal') === '1');
  const setDays = (d: number) => {
    localStorage.setItem('padel-lvl:an-days', String(d));
    setDaysRaw(d);
  };
  const setInternal = (v: boolean) => {
    localStorage.setItem('padel-lvl:an-internal', v ? '1' : '0');
    setInternalRaw(v);
  };
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    setError(null);
    getAnalytics(days, internal)
      .then((d) => !stop && setData(d))
      .catch((e) => !stop && setError((e as Error).message));
    return () => {
      stop = true;
    };
  }, [days, internal]);

  return (
    <section className="superadmin-section stats-panel">
      <div className="row between wrap">
        <h2 className="sr-only">Аналітика</h2>
        <div className="analytics__filters">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Період">
            <option value={7}>7 днів</option>
            <option value={30}>30 днів</option>
            <option value={60}>60 днів</option>
          </select>
          <label className="small">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> враховувати суперадмінів
          </label>
        </div>
      </div>
      <p className="hint">
        Відвідувач — окремий браузер (без cookie). Події зберігаються 60 днів. Оцінки, навички й відгуки рахуються з бази.
        Помилки JavaScript у користувачів —{' '}
        <a href="https://padel-lvl.sentry.io/issues/" target="_blank" rel="noreferrer">
          у Sentry
        </a>
        .
      </p>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Завантаження…</p>}
      {data && <Report data={data} />}
      <CardShareBlock days={days} internal={internal} />
      <BotBlock days={days} />
    </section>
  );
}

function Report({ data }: { data: AnalyticsSummary }) {
  const t = data.totals;
  const f = data.funnel;
  const funnel = [
    { label: 'Відвідали сайт', value: f.visitors },
    { label: 'Відкрили картку гравця', value: f.player },
    { label: 'Відкрили сторінку Pro', value: f.pro_page },
    { label: 'Почали оплату', value: f.pay_start },
    { label: 'Оплатили', value: f.paid },
  ];
  const roles = Object.entries(data.roles ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <div className="stat-tiles">
        <Tile label="Відвідувачів" value={n(t.visitors)} />
        <Tile label="З них увійшли" value={n(t.users)} />
        <Tile label="Переглядів сторінок" value={n(t.views)} />
        <Tile label="Акаунтів усього" value={n(t.profiles)} />
        <Tile label="Гравців у базі" value={n(t.players)} />
        <Tile label="Активних Pro" value={n(t.pro_active)} />
        <Tile label="Розмір бази" value={`${fmtNum(data.db_bytes / 1024 / 1024, 1)} MB`} note="з 500 MB" />
      </div>

      <h3>Відвідувачі по днях</h3>
      <DailyBars days={data.days} pick={(d) => d.visitors} unit="відвідувачів" totalNote="сума по днях: той самий браузер у різні дні рахується щодня" />

      <h3>Активність по днях</h3>
      <div className="analytics__multiples">
        <div>
          <div className="small muted">Оцінки рівня</div>
          <DailyBars days={data.days} pick={(d) => d.votes} unit="оцінок" compact />
        </div>
        <div>
          <div className="small muted">Оцінки навичок</div>
          <DailyBars days={data.days} pick={(d) => d.skills} unit="оцінок навичок" compact />
        </div>
        <div>
          <div className="small muted">Відгуки</div>
          <DailyBars days={data.days} pick={(d) => d.comments} unit="відгуків" compact />
        </div>
        <div>
          <div className="small muted">Нові акаунти</div>
          <DailyBars days={data.days} pick={(d) => d.new_users} unit="нових акаунтів" compact />
        </div>
      </div>

      <div className="analytics__grid">
        <div>
          <h3>Воронка Pro</h3>
          <div className="funnel">
            {funnel.map((s) => (
              <div className="funnel__row" key={s.label}>
                <span className="funnel__label">{s.label}</span>
                <span className="funnel__bar">
                  <span style={{ width: `${f.visitors ? Math.max((s.value / f.visitors) * 100, s.value ? 2 : 0) : 0}%` }} />
                </span>
                <span className="funnel__value">
                  {n(s.value)} <span className="muted">{pct(s.value, f.visitors)}</span>
                </span>
              </div>
            ))}
          </div>
          {data.pro_from?.length ? (
            <p className="small muted">
              Звідки переходять на Pro:{' '}
              {data.pro_from.map((p, i) => (
                <span key={p.from}>
                  {i > 0 && ', '}
                  {ROUTE_LABELS[p.from] ?? p.from} — {n(p.clicks)}
                </span>
              ))}
            </p>
          ) : null}
        </div>

        <div>
          <h3>Хто заходить</h3>
          {roles.length ? (
            <table className="table analytics__table">
              <tbody>
                {roles.map(([r, v]) => (
                  <tr key={r}>
                    <td>{ROLE_LABELS[r] ?? r}</td>
                    <td className="num">{n(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted small">Ще немає даних.</p>
          )}
          <p className="small muted">Відвідувачі за роллю на момент візиту. Один браузер може бути і гостем, і Free.</p>
        </div>

        <div>
          <h3>Сторінки</h3>
          <CountTable
            rows={(data.pages ?? []).map((p) => ({ key: p.route, label: ROUTE_LABELS[p.route] ?? p.route, a: p.views, b: p.visitors }))}
            a="переглядів"
            b="відвідувачів"
          />
        </div>

        <div>
          <h3>Дії</h3>
          <CountTable
            rows={(data.actions ?? []).map((p) => ({ key: p.name, label: ACTION_LABELS[p.name] ?? p.name, a: p.events, b: p.visitors }))}
            a="разів"
            b="відвідувачів"
          />
        </div>
      </div>

      <h3>Найпопулярніші гравці</h3>
      <CountTable
        rows={(data.top_players ?? []).map((p) => ({
          key: p.id,
          label: <a href={href.player(p.id)}>{p.name}</a>,
          a: p.views,
          b: p.visitors,
        }))}
        a="переглядів"
        b="відвідувачів"
      />
    </>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat-tile">
      <div className="stat-tile__value">{value}</div>
      <div className="stat-tile__label">
        {label}
        {note && <span className="muted"> · {note}</span>}
      </div>
    </div>
  );
}

function CountTable({ rows, a, b }: { rows: Array<{ key: string; label: React.ReactNode; a: number; b: number }>; a: string; b: string }) {
  if (!rows.length) return <p className="muted small">Ще немає даних.</p>;
  return (
    <table className="table analytics__table">
      <thead>
        <tr>
          <th />
          <th className="num">{a}</th>
          <th className="num">{b}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td>{r.label}</td>
            <td className="num">{n(r.a)}</td>
            <td className="num">{n(r.b)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Стовпчики по днях: одна серія, підпис максимуму, підказка на кожному дні. */
function DailyBars({
  days,
  pick,
  unit,
  compact = false,
  totalNote,
}: {
  days: AnalyticsDay[];
  pick: (d: AnalyticsDay) => number;
  unit: string;
  compact?: boolean;
  /** пояснення до «Усього» — для відвідувачів це сума по днях, а не плитка «Відвідувачів» (SUPER-B-08) */
  totalNote?: string;
}) {
  // малі графіки — вужчий viewBox: на сторінці вони ~300 px, і підпис максимуму лишається читабельним (SUPER-B-04)
  const W = compact ? 320 : 640;
  const H = compact ? 80 : 150;
  const top = 14;
  const bottom = compact ? 4 : 20;
  const values = days.map(pick);
  const max = Math.max(1, ...values);
  const total = values.reduce((s, v) => s + v, 0);
  const step = W / Math.max(days.length, 1);
  const gap = Math.min(4, step * 0.25);
  const bw = Math.max(step - gap, 1);
  const r = Math.min(4, bw / 2);
  const y = (v: number) => H - bottom - (v / max) * (H - top - bottom);
  const base = H - bottom;
  const maxIdx = values.lastIndexOf(Math.max(...values));
  const ticks = compact ? [] : [0, Math.floor((days.length - 1) / 2), days.length - 1].filter((v, i, arr) => arr.indexOf(v) === i);

  return (
    <figure className={`chart daily-bars${compact ? ' daily-bars--compact' : ''}`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${unit}: усього ${total} за ${days.length} днів`}>
        <line className="chart__axisline" x1={0} x2={W} y1={base} y2={base} />
        {days.map((d, i) => {
          const v = values[i];
          const x = i * step + gap / 2;
          const yy = y(v);
          const h = base - yy;
          // стовпчик із заокругленим верхом, низ прямий — на базовій лінії
          const path =
            v > 0
              ? `M${x},${base} V${yy + Math.min(r, h)} Q${x},${yy} ${x + Math.min(r, h)},${yy} H${x + bw - Math.min(r, h)} Q${x + bw},${yy} ${x + bw},${yy + Math.min(r, h)} V${base} Z`
              : '';
          return (
            <g key={d.d} className="daily-bars__day">
              <title>{`${dayLabel(d.d)}: ${v} ${unit}`}</title>
              <rect className="chart__hit" x={i * step} y={0} width={step} height={H} />
              {path && <path className="daily-bars__bar" d={path} />}
            </g>
          );
        })}
        {values[maxIdx] > 0 && (
          <text className="chart__label" x={Math.min(Math.max(maxIdx * step + step / 2, 12), W - 12)} y={y(values[maxIdx]) - 4} textAnchor="middle">
            {values[maxIdx]}
          </text>
        )}
        {ticks.map((i) => (
          <text key={i} className="chart__axis" x={i * step + step / 2} y={H - 4} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
            {dayLabel(days[i].d)}
          </text>
        ))}
      </svg>
      {!compact && (
        <figcaption className="small muted">
          Усього {n(total)} за період{totalNote ? ` (${totalNote})` : ''}. Наведіть на стовпчик, щоб побачити день.
        </figcaption>
      )}
      {compact && <figcaption className="small muted">Усього {n(total)}</figcaption>}
    </figure>
  );
}

/** Бот у чатах (#10) і переоцінка (#11): скільки чатів підключили, як часто користуються командами. */
function BotBlock({ days }: { days: number }) {
  const [d, setD] = useState<BotStats | null>(null);
  useEffect(() => {
    let stop = false;
    getBotStats(days)
      .then((x) => !stop && setD(x))
      .catch(() => !stop && setD(null));
    return () => {
      stop = true;
    };
  }, [days]);
  if (!d) return null;
  // групи й супергрупи — разом
  const rows = new Map<string, { label: string; n: number; found: number }>();
  for (const c of d.commands) {
    const chat = CHAT_LABELS[c.chat ?? ''] ?? c.chat ?? '';
    const key = `${c.cmd}|${chat}`;
    const r = rows.get(key) ?? { label: `${BOT_CMD_LABELS[c.cmd] ?? c.cmd}${c.cmd.startsWith('rerate') || c.cmd.startsWith('match') || c.cmd === 'limit' ? '' : ` · ${chat}`}`, n: 0, found: 0 };
    r.n += c.n;
    r.found += c.found;
    rows.set(key, r);
  }
  // команди по днях (Київ), з нулями для днів без команд
  const byDay = new Map(d.daily.map((x) => [x.day, x.n]));
  const series: AnalyticsDay[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
    series.push({ d: day } as AnalyticsDay);
  }
  const active = d.chats.filter((c) => !c.removed);
  return (
    <>
      <h3>Бот у чатах</h3>
      <div className="stat-tiles">
        <Tile label="Груп з ботом зараз" value={n(d.groups_active)} note={`усього було ${n(d.groups_total)}`} />
        <Tile label="Користувалися ботом" value={n(d.groups_used)} note="груп за період" />
        <Tile label="Нових груп" value={n(d.groups_new)} note={d.groups_left ? `вийшли з ${n(d.groups_left)}` : 'за період'} />
        <Tile label="Учасників у групах" value={n(d.members_reach)} note="охоплення зараз" />
        <Tile label="Людей писали боту" value={n(d.users)} note={`з них в особисті ${n(d.users_private)}`} />
        {d.groups_blocked > 0 && <Tile label="Заблоковано груп" value={n(d.groups_blocked)} />}
      </div>
      <p className="small muted">Команди /lvl, /check і /match по днях:</p>
      <DailyBars days={series} pick={(x) => byDay.get(x.d) ?? 0} unit="команд бота" compact />
      {rows.size > 0 ? (
        <table className="players stats-table bot-cmds">
          <thead>
            <tr>
              <th>Команда</th>
              <th className="right">Разів</th>
              <th className="right">Знайдено</th>
            </tr>
          </thead>
          <tbody>
            {[...rows.values()]
              .sort((a, b) => b.n - a.n)
              .map((r) => (
                <tr key={r.label} className="no-hover">
                  <td>{r.label}</td>
                  <td className="right">{n(r.n)}</td>
                  <td className="right">{n(r.found)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small">Команд бота за період ще не було.</p>
      )}
      {active.length > 0 && (
        <p className="small muted">
          Найактивніші групи:{' '}
          {[...active]
            .sort((a, b) => b.commands - a.commands)
            .slice(0, 5)
            .map((c, i) => (
              <span key={c.chat_id}>
                {i > 0 && ', '}
                {c.title ?? 'без назви'} — {n(c.commands)}
              </span>
            ))}
          . Список усіх груп і блокування — «Суперадмін → Бот».
        </p>
      )}
    </>
  );
}

/** Канали «Поділитися карткою»: мережа, спосіб або формат картинки з QR (#9). */
const SHARE_CH: Record<string, string> = {
  share: 'Меню «Поділитися» (телефон)',
  download: 'Завантажили картинку',
  copy_img: 'Скопіювали картинку',
  copy: 'Скопіювали посилання',
  tg: 'Telegram',
  wa: 'WhatsApp',
  vb: 'Viber',
  th: 'Threads',
  fb: 'Facebook',
  x: 'X',
  post: 'QR на пості',
  story: 'QR у сторіс',
};
const SHARE_FORMAT: Record<string, string> = { card: 'картка', post: 'пост 4:5', story: 'сторіс 9:16' };

function CardShareBlock({ days, internal }: { days: number; internal: boolean }) {
  const [d, setD] = useState<CardShareStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    setError(null);
    getCardShareStats(days, internal)
      .then((x) => !stop && setD(x))
      .catch((e) => !stop && setError((e as Error).message));
    return () => {
      stop = true;
    };
  }, [days, internal]);
  const n = (v: number) => v.toLocaleString('uk-UA');
  return (
    <>
      <h3>Поділилися картками</h3>
      {error && <p className="error small">{error}</p>}
      {!d && !error && <p className="muted small">Завантаження…</p>}
      {d && (
        <>
          <div className="stat-tiles">
            <Tile label="Поділилися" value={n(d.shares)} note={d.formats.length ? d.formats.map((f) => `${SHARE_FORMAT[f.format] ?? f.format} ${n(f.shares)}`).join(' · ') : 'за період'} />
            <Tile label="Переходів з карток" value={n(d.visits)} note={`відвідувачів ${n(d.visitors)}`} />
          </div>
          {d.channels.length > 0 ? (
            <table className="players stats-table bot-cmds">
              <thead>
                <tr>
                  <th>Канал</th>
                  <th className="right">Поділилися</th>
                  <th className="right">Переходів</th>
                  <th className="right">Відвідувачів</th>
                </tr>
              </thead>
              <tbody>
                {d.channels.map((c) => (
                  <tr key={c.ch}>
                    <td>{SHARE_CH[c.ch] ?? c.ch}</td>
                    <td className="right">{n(c.shares)}</td>
                    <td className="right">{n(c.visits)}</td>
                    <td className="right">{n(c.visitors)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted small">Ще ніхто не ділився карткою.</p>
          )}
        </>
      )}
    </>
  );
}
