import { useEffect, useState } from 'react';
import { addAdmin, grantPro, listAdmins, listPro, removeAdmin, revokePro, type AdminEntry, type ProEntry } from '../lib/api';
import { listOrders, paymentsEnabled, setPaymentsEnabled, type OrderEntry } from '../lib/api';
import { botLeaveChat, botUnblockChat, botWebhook, getBotStats, sendRerateTest, type BotChat, type BotWebhookState } from '../lib/api';
import { addClub, addCoach, deleteClub, listClubs, removeCoach, updateClub, type ClubWithCoaches } from '../lib/api';
import { REGIONS } from '../lib/regions';
import { useAuth } from '../lib/auth';
import { AnalyticsPanel } from '../components/AnalyticsPanel';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { reportError } from '../lib/sentry';
import { normalizeTelegram } from '../lib/telegram';
import { foldName } from '../lib/names';

const TABS = [
  { id: 'analytics', label: 'Аналітика' },
  { id: 'admins', label: 'Адміністратори' },
  { id: 'coaches', label: 'Тренери й клуби' },
  { id: 'pro', label: 'Pro й оплати' },
  { id: 'bot', label: 'Бот' },
  { id: 'service', label: 'Фото й помилки' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Вкладка з адреси: #/superadmin/<вкладка> — щоб після оновлення сторінки лишатися там само. */
const tabFromHash = (): TabId => {
  const t = location.hash.split('/')[2] as TabId | undefined;
  return TABS.some((x) => x.id === t) ? t! : 'analytics';
};

/** Сторінка суперадміна: розділи на вкладках. */
export function SuperAdminPage() {
  const { isSuperAdmin } = useAuth();
  const [tab, setTab] = useState<TabId>(tabFromHash);
  // перехід за посиланням на іншу вкладку (#/superadmin/pro тощо) перемикає її (SUPER-B-03)
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  if (!isSuperAdmin) return <p className="page muted">Сторінка доступна лише суперадміністратору.</p>;

  const choose = (id: TabId) => {
    setTab(id);
    history.replaceState(null, '', `${location.pathname}${location.search}#/superadmin/${id}`);
  };

  return (
    <div className="page narrow">
      <h1>Суперадмін</h1>
      <div className="sa-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : undefined} onClick={() => choose(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'analytics' && <AnalyticsPanel />}
      {tab === 'admins' && <AdminsSection />}
      {tab === 'coaches' && <ClubsSection />}
      {tab === 'pro' && (
        <>
          <ProSection />
          <PaymentsSection />
        </>
      )}
      {tab === 'bot' && (
        <>
          <BotSection />
          <BotChatsSection />
          <MatchHelpSection />
          <RerateTestSection />
        </>
      )}
      {tab === 'service' && (
        <>
          <section className="superadmin-section">
            <h2>Помилки (Sentry)</h2>
            <p className="hint">
              Помилки JavaScript у користувачів автоматично потрапляють у{' '}
              <a href="https://padel-lvl.sentry.io/issues/" target="_blank" rel="noreferrer">
                Sentry
              </a>
              . Кнопка нижче надсилає тестову помилку, щоб перевірити, що все працює.
            </p>
            <button className="btn btn--sm" onClick={() => reportError(new Error('Тестова помилка з панелі суперадміна'))}>
              Надіслати тестову помилку
            </button>
          </section>
        </>
      )}
    </div>
  );
}

/** Адміністратори: суперадмін призначає й знімає за Telegram-ніком. */
function AdminsSection() {
  const { isSuperAdmin, refresh } = useAuth();
  const [admins, setAdmins] = useState<AdminEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [nick, setNick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = () =>
    listAdmins()
      .then(setAdmins)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    if (isSuperAdmin) void load();
  }, [isSuperAdmin]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      await load();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const tg = normalizeTelegram(nick);
    if (!tg) return setError('Вкажіть Telegram: @username або посилання t.me/…');
    void run(async () => {
      await addAdmin(tg);
      setNick('');
      setAdding(false);
      setDone(`Додано адміністратора @${tg}`);
    });
  };

  return (
      <section className="superadmin-section">
      <div className="row between">
        {/* назва вкладки вже над розділом — заголовок лише для читачів екрана (LAYOUT-08) */}
        <h2 className="sr-only">Адміністратори</h2>
        {!adding && (
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Додати адміністратора
          </button>
        )}
      </div>
      <p className="hint">
        Адміністратори ставлять оцінки з більшою вагою та позначки гравцям. Дані Pro вони бачать лише з підпискою. Права
        можна видати й тому, хто ще не входив: вони ввімкнуться при першому вході з цим Telegram.
      </p>

      {adding && (
        <form className="card add-admin" onSubmit={submit}>
          <input autoFocus value={nick} onChange={(e) => setNick(e.target.value)} placeholder="@username або t.me/username" />
          <button type="submit" className="btn btn--primary" disabled={busy}>
            Додати
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAdding(false);
              setNick('');
            }}
          >
            Скасувати
          </button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      {done && !error && <p className="notice small">✓ {done}</p>}
      {!admins && !error && <p className="muted">Завантаження…</p>}

      {admins && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Telegram</th>
                <th>Гравець</th>
                <th>Призначено</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.telegram} className="no-hover">
                  <td>
                    <b>@{a.telegram}</b>
                    {a.is_superadmin && <span className="tag tag--ok">суперадмін</span>}
                  </td>
                  <td>
                    {a.player_id ? (
                      <a href={href.player(a.player_id)}>{a.display_name}</a>
                    ) : a.has_profile ? (
                      a.display_name
                    ) : (
                      <span className="muted small">ще не входив</span>
                    )}
                  </td>
                  <td className="muted small">{fmtDate(a.created_at, false)}</td>
                  <td className="right">
                    {!a.is_superadmin && (
                      <button
                        className="btn btn--sm btn--ghost"
                        disabled={busy}
                        title="Забрати права адміністратора"
                        onClick={() => confirm(`Забрати права адміністратора в @${a.telegram}?`) && run(() => removeAdmin(a.telegram))}
                      >
                        Видалити
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </section>
  );
}

/** Бот Telegram: вебхук для команд /start і /stop (сповіщення, ідея 4). */
function BotSection() {
  const [state, setState] = useState<BotWebhookState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: 'check' | 'setup', force = false) => {
    setBusy(true);
    setError(null);
    try {
      setState(await botWebhook(action, force));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run('check');
  }, []);

  const foreign = !!state && !state.connected && !!state.current;
  return (
    <section className="superadmin-section">
      <h2>Бот Telegram</h2>
      <p className="hint">
        Сповіщення надсилає функція notify-send (раз на 5 хвилин, 10:00–22:00). Щоб у боті працювали команди /start і /stop і щоб бачити,
        коли бота заблокували, до нього має бути підключений вебхук — функція bot-webhook.
      </p>
      {state && (
        <p className={state.connected ? '' : 'notice'}>
          {state.connected ? '✓ Вебхук підключено.' : foreign ? `У бота інший вебхук: ${state.current}` : 'Вебхук не підключено.'}
          {state.pending ? ` Оновлень у черзі: ${state.pending}.` : ''}
          {state.last_error ? ` Остання помилка Telegram: ${state.last_error}` : ''}
        </p>
      )}
      {error && <p className="error small">{error}</p>}
      <div className="row gap wrap">
        <button className="btn btn--sm" disabled={busy} onClick={() => run('check')}>
          Перевірити
        </button>
        {state && !state.connected && (
          <button className="btn btn--sm btn--primary" disabled={busy} onClick={() => run('setup', foreign)}>
            {foreign ? 'Замінити на bot-webhook' : 'Підключити вебхук'}
          </button>
        )}
        {state?.connected && (
          <button className="btn btn--sm" disabled={busy} onClick={() => run('setup')} title="Повторно надіслати Telegram налаштування вебхука й команди (після зміни функції бота)">
            Оновити налаштування
          </button>
        )}
      </div>
    </section>
  );
}

/** Групи з ботом: хто й наскільки користується; вивести бота й заблокувати групу. */
function BotChatsSection() {
  const [chats, setChats] = useState<BotChat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null); // chat_id, для якого відкрито підтвердження
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = () =>
    getBotStats(30)
      .then((d) => setChats(d.chats))
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
  }, []);

  const leave = async (c: BotChat) => {
    setBusy(true);
    setError(null);
    try {
      const r = await botLeaveChat(c.chat_id, reason);
      setNote(
        r.left
          ? `Бот вийшов із «${c.title ?? 'без назви'}». Якщо його додадуть знову — одразу вийде.`
          : `«${c.title ?? 'без назви'}» заблоковано${r.message ? ` (Telegram: ${r.message})` : ''}.`,
      );
      setLeaving(null);
      setReason('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const unblock = async (c: BotChat) => {
    setBusy(true);
    setError(null);
    try {
      await botUnblockChat(c.chat_id);
      setNote(`«${c.title ?? 'без назви'}» розблоковано: бот працюватиме, якщо його знову додадуть у групу.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="superadmin-section">
      <h2>Групи з ботом</h2>
      <p className="hint">
        Активність — за 30 днів: команди /lvl, /check, /match і скільки різних людей їх надсилали. «Вивести» — бот виходить із групи, а
        група блокується: якщо бота додадуть знову, він одразу вийде.
      </p>
      {error && <p className="error small">{error}</p>}
      {note && <p className="ok small">{note}</p>}
      {chats === null ? (
        <p className="muted">Завантаження…</p>
      ) : chats.length === 0 ? (
        <p className="muted">Бота ще не додавали в групи.</p>
      ) : (
        <div className="table-scroll">
          <table className="players stats-table">
            <thead>
              <tr>
                <th>Група</th>
                <th className="right">Учасників</th>
                <th className="right">Команд</th>
                <th className="right">Людей</th>
                <th>Остання команда</th>
                <th>Стан</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {chats.map((c) => (
                <tr key={c.chat_id} className="no-hover">
                  <td>
                    {c.title ?? 'без назви'}
                    <div className="muted small">додано {fmtDate(c.added_at, false)}</div>
                  </td>
                  <td className="right">{c.members ?? '—'}</td>
                  <td className="right">
                    {c.commands}
                    {c.limits > 0 && <div className="muted small">ліміт: {c.limits}</div>}
                  </td>
                  <td className="right">{c.users}</td>
                  <td>{c.last_at ? fmtDate(c.last_at) : '—'}</td>
                  <td>
                    {c.blocked ? (
                      <span className="error small" title={c.blocked_reason ?? undefined}>
                        заблоковано{c.blocked_reason ? `: ${c.blocked_reason}` : ''}
                      </span>
                    ) : c.removed ? (
                      <span className="muted small">бота прибрали</span>
                    ) : (
                      <span className="ok small">бот у групі</span>
                    )}
                  </td>
                  <td>
                    {c.blocked ? (
                      <button className="btn btn--sm" disabled={busy} onClick={() => unblock(c)}>
                        Розблокувати
                      </button>
                    ) : leaving === c.chat_id ? (
                      <div className="stack">
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Причина (для себе)"
                          maxLength={300}
                          aria-label="Причина блокування"
                        />
                        <div className="row gap">
                          <button className="btn btn--sm btn--danger" disabled={busy} onClick={() => leave(c)}>
                            {busy ? 'Виводжу…' : 'Вивести й заблокувати'}
                          </button>
                          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => setLeaving(null)}>
                            Скасувати
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="btn btn--sm"
                        disabled={busy}
                        onClick={() => {
                          setLeaving(c.chat_id);
                          setReason('');
                          setNote(null);
                        }}
                      >
                        {c.removed ? 'Заблокувати' : 'Вивести бота'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Підказка суперадміну: як запустити прогноз матчу (#13). Сторінки матчу немає — усе в чаті. */
function MatchHelpSection() {
  return (
    <section className="superadmin-section">
      <h2>Прогноз матчу</h2>
      <p className="hint">Лише суперадмін і лише в групі, куди додано бота. Від інших людей команду бот ігнорує.</p>
      <p>
        <code>/match [тема] @a1 @a2 @b1 @b2 хвилини [заголовок]</code>
      </p>
      <ul className="hint">
        <li>
          Наприклад: <code>/match lazer @a1 @a2 @b1 @b2 20 Фінал Kyiv Open</code>. Перші два ніки — пара А (синя), наступні два — пара Б
          (червона). Замість ніка можна написати @прізвище — бот знайде гравця в базі й підставить його нік.
        </li>
        <li>Тема — <code>led-vogon</code> (типова) або <code>lazer</code>. Таймер — від 1 до 60 хвилин. Заголовок постера — необов'язково, без нього — назва чату й дата.</li>
        <li>Помилки в команді й гравців, яких немає в Padel LVL (вони будуть силуетом), бот пише вам в особисті.</li>
        <li>Щоб бот прибирав вашу команду з чату, зробіть його адміном із правом видаляти повідомлення.</li>
        <li>Після таймера пост закривається, а за 1–2 хвилини бот надсилає відео-постер у відповідь. Відео ніде не зберігається.</li>
      </ul>
    </section>
  );
}

const SOURCE_LABEL: Record<ProEntry['source'], string> = { payment: 'оплата', promo: 'промо' };
const DURATIONS = [
  { days: 30, label: '1 місяць' },
  { days: 90, label: '3 місяці' },
  { days: 180, label: '6 місяців' },
  { days: 365, label: '12 місяців' },
];

/** Безкоштовна видача Pro (промо, реклама) і список активних підписок. */
function ProSection() {
  const { refresh } = useAuth();
  const [subs, setSubs] = useState<ProEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [nick, setNick] = useState('');
  const [days, setDays] = useState(30);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = () =>
    listPro()
      .then(setSubs)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      await load();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const tg = normalizeTelegram(nick);
    if (!tg) return setError('Вкажіть Telegram: @username або посилання t.me/…');
    void run(async () => {
      const until = await grantPro(tg, days, note);
      setNick('');
      setNote('');
      setAdding(false);
      // підтвердження з підсумковим строком — рядок у таблиці не треба шукати очима (SUPER-A-05)
      setDone(`Pro для @${tg} — до ${fmtDate(until, false)}`);
    });
  };

  return (
    <section className="superadmin-section">
      <div className="row between">
        <h2>Pro</h2>
        {!adding && (
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Видати Pro
          </button>
        )}
      </div>
      <p className="hint">
        Безкоштовний Pro для промо чи реклами. Якщо в людини вже є Pro, новий строк додається після його закінчення. Видати
        можна лише тому, хто вже входив на сайт.
      </p>
      {adding && (
        <form className="card add-admin" onSubmit={submit}>
          <input autoFocus value={nick} onChange={(e) => setNick(e.target.value)} placeholder="@username" />
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DURATIONS.map((d) => (
              <option key={d.days} value={d.days}>
                {d.label}
              </option>
            ))}
          </select>
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Примітка, напр. реклама у клубі" />
          <button type="submit" className="btn btn--primary" disabled={busy}>
            Видати
          </button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>
            Скасувати
          </button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      {done && !error && <p className="notice small">✓ {done}</p>}
      {!subs && !error && <p className="muted">Завантаження…</p>}
      {subs && subs.length === 0 && <p className="muted">Активних підписок немає.</p>}
      {subs && subs.length > 0 && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Користувач</th>
                <th>Джерело</th>
                <th>Діє з</th>
                <th>Діє до</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id} className="no-hover">
                  <td>
                    {s.player_id ? <a href={href.player(s.player_id)}>{s.display_name}</a> : <b>{s.display_name}</b>}
                    <div className="muted small">@{s.telegram}</div>
                  </td>
                  <td>
                    <span className="tag">{SOURCE_LABEL[s.source]}</span>
                    {s.note && <div className="muted small">{s.note}</div>}
                  </td>
                  <td className="small">{fmtDate(s.starts_at, false)}</td>
                  <td className="small">{fmtDate(s.ends_at, false)}</td>
                  <td className="right">
                    {/* не «Скасувати», як закриття форми (SUPER-A-03), і з підтвердженням */}
                    <button
                      className="btn btn--sm btn--ghost"
                      disabled={busy}
                      onClick={() => confirm(`Відкликати Pro в @${s.telegram} (до ${fmtDate(s.ends_at, false)})?`) && run(() => revokePro(s.id))}
                    >
                      Відкликати
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const ORDER_STATUS: Record<string, string> = {
  created: 'очікує', processing: 'обробка', hold: 'обробка', success: 'оплачено', failure: 'не пройшла',
  expired: 'прострочено', reversed: 'повернуто', error: 'помилка',
};

/** Оплати: вмикач кнопок і останні замовлення. */
function PaymentsSection() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [orders, setOrders] = useState<OrderEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    paymentsEnabled().then(setEnabled);
    listOrders().then(setOrders).catch((e) => setError((e as Error).message));
  }, []);

  const toggle = async () => {
    setError(null);
    try {
      setEnabled(await setPaymentsEnabled(!enabled));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="superadmin-section">
      <h2>Оплати</h2>
      <p className="hint">
        monobank, разова покупка: 150 грн / 31 день, 1500 грн / 365 днів. Вмикайте, коли в секретах Supabase є MONO_TOKEN і
        перевірено тестову оплату.
      </p>
      <div className="row gap">
        <span>
          Кнопки оплати: <b className={enabled ? 'ok' : undefined}>{enabled == null ? '…' : enabled ? 'увімкнено' : 'вимкнено'}</b>
        </span>
        {enabled != null && (
          <button className="btn btn--sm" onClick={toggle}>
            {enabled ? 'Вимкнути' : 'Увімкнути'}
          </button>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
      {orders && orders.length === 0 && <p className="muted">Оплат ще не було.</p>}
      {orders && orders.length > 0 && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Користувач</th>
                <th>Тариф</th>
                <th>Сума</th>
                <th>Статус</th>
                <th>Дата</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    {o.display_name ?? '—'} {o.telegram && <span className="muted small">@{o.telegram}</span>}
                  </td>
                  <td>{o.plan}</td>
                  <td className="num">{(o.amount / 100).toLocaleString('uk-UA')} грн</td>
                  <td title={o.failure_reason ?? undefined}>{ORDER_STATUS[o.status] ?? o.status}</td>
                  <td>{fmtDate(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Тренери й довідник клубів (#12): клуби додає й видаляє лише суперадмін; тренер — гравець з бази, прив'язаний до клубу. */
function ClubsSection() {
  const [clubs, setClubs] = useState<ClubWithCoaches[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [coachFor, setCoachFor] = useState<number | null>(null);
  const [coachNick, setCoachNick] = useState('');
  // клуб, у рядку якого сталася помилка (COACH-01): показуємо її там, а не вгорі сторінки
  const [errAt, setErrAt] = useState<number | null>(null);

  const load = () =>
    listClubs()
      .then(setClubs)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
  }, []);

  const run = async (action: () => Promise<void>, at: number | null = null) => {
    setBusy(true);
    setError(null);
    setErrAt(at);
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = (clubs ?? []).filter((c) =>
    q
      ? [c.name, c.city, ...c.coaches.map((x) => `${x.full_name} @${x.telegram}`)].some((t) => foldName(t).includes(foldName(q)))
      : showAll || c.coaches.length > 0,
  );
  // групи — за областю, а не за населеним пунктом (COACH-07: було 31 група, переважно з одного клубу); порядок — як у довіднику
  const NO_REGION = 'Без області';
  const regionOf = (c: ClubWithCoaches) => c.region || NO_REGION;
  const rank = (r: string) => (r === NO_REGION ? 999 : REGIONS.indexOf(r) < 0 ? 998 : REGIONS.indexOf(r));
  const groups = [...new Set(visible.map(regionOf))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'uk'));
  const coachCount = new Set((clubs ?? []).flatMap((c) => c.coaches.map((x) => x.player_id))).size;

  const submitCoach = (e: React.FormEvent, clubId: number) => {
    e.preventDefault();
    const tg = normalizeTelegram(coachNick);
    if (!tg) {
      setErrAt(clubId);
      return setError('Вкажіть Telegram тренера: @username або посилання t.me/…');
    }
    void run(async () => {
      await addCoach(clubId, tg);
      setCoachNick('');
      setCoachFor(null);
    }, clubId);
  };

  return (
    <section className="superadmin-section">
      <div className="row between wrap">
        <h2 className="sr-only">Тренери й клуби</h2>
        {!adding && (
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            + Додати клуб
          </button>
        )}
      </div>
      <p className="hint">
        Тренер — гравець з бази, прив'язаний до одного чи кількох клубів: біля його імені з'являється значок «T», а в профілі — назва
        клубу. Щоб зняти плашку, приберіть тренера з усіх клубів. Довідник клубів ведете лише ви.
      </p>
      {adding && (
        <ClubForm
          busy={busy}
          onCancel={() => setAdding(false)}
          onSave={(name, city, region) =>
            run(async () => {
              await addClub(name, city, region);
              setAdding(false);
            })
          }
        />
      )}
      {error && errAt == null && <p className="error">{error}</p>}
      {!clubs && !error && <p className="muted">Завантаження…</p>}
      {clubs && (
        <>
          <div className="row gap wrap">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Пошук: клуб, місто чи тренер"
              style={{ flex: 1, minWidth: 200 }}
            />
            <span className="muted small">
              Клубів: {clubs.length} · тренерів: {coachCount}
            </span>
            {!q && (
              <button className="btn btn--sm" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Лише клуби з тренерами' : `Показати всі клуби (${clubs.length})`}
              </button>
            )}
          </div>
          {visible.length === 0 && <p className="muted">{q ? 'Нічого не знайдено.' : 'Тренерів ще немає. Знайдіть клуб і додайте тренера.'}</p>}
          {groups.map((group) => (
            <div key={group}>
              <h3 className="clubs-city">
                {group} <span className="muted small">· {visible.filter((c) => regionOf(c) === group).length}</span>
              </h3>
              <div className="card">
                {visible
                  .filter((c) => regionOf(c) === group)
                  .sort((a, b) => a.city.localeCompare(b.city, 'uk') || a.name.localeCompare(b.name, 'uk'))
                  .map((c) => (
                      <div key={c.id} className="club-row">
                        <div className="club-row__main">
                          {editId === c.id ? (
                            // правка на місці (COACH-08): без картки в картці, тренери клубу лишаються видно
                            <ClubForm
                              club={c}
                              busy={busy}
                              inline
                              onCancel={() => setEditId(null)}
                              onSave={(name, cty, region) =>
                                run(async () => {
                                  await updateClub(c.id, name, cty, region);
                                  setEditId(null);
                                }, c.id)
                              }
                            />
                          ) : (
                            <div className="club-row__name">
                              {c.name} <span className="muted small">· {c.city}</span>
                            </div>
                          )}
                          {c.coaches.length > 0 && (
                            <div className="club-row__coaches">
                              {c.coaches.map((x) => (
                                <span key={x.player_id} className="coach-chip">
                                  <a href={href.player(x.player_id)}>{x.full_name}</a>
                                  <button
                                    title="Прибрати тренера з клубу"
                                    aria-label={`Прибрати ${x.full_name} з клубу`}
                                    disabled={busy}
                                    onClick={() => run(() => removeCoach(c.id, x.player_id), c.id)}
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {coachFor === c.id && (
                            <form className="row gap wrap" style={{ marginTop: '.4rem' }} onSubmit={(e) => submitCoach(e, c.id)}>
                              <input autoFocus value={coachNick} onChange={(e) => setCoachNick(e.target.value)} placeholder="@нік тренера" />
                              <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>
                                Додати
                              </button>
                              <button type="button" className="btn btn--sm" onClick={() => setCoachFor(null)}>
                                Скасувати
                              </button>
                            </form>
                          )}
                          {error && errAt === c.id && (
                            <p className="error small" role="alert" style={{ marginTop: '.3rem' }}>
                              {error}
                            </p>
                          )}
                        </div>
                        {editId !== c.id && (
                        <div className="club-row__actions">
                          <button
                            className="btn btn--sm"
                            onClick={() => {
                              setCoachFor(c.id);
                              setCoachNick('');
                            }}
                          >
                            + Тренер
                          </button>
                          <button className="btn btn--sm btn--ghost" onClick={() => setEditId(c.id)}>
                            Змінити
                          </button>
                          <button
                            className="btn btn--sm btn--ghost"
                            disabled={busy}
                            onClick={() => {
                              const msg = c.coaches.length
                                ? `Видалити клуб «${c.name}»? Тренери (${c.coaches.length}) втратять прив'язку до нього.`
                                : `Видалити клуб «${c.name}»?`;
                              if (confirm(msg)) void run(() => deleteClub(c.id), c.id);
                            }}
                          >
                            Видалити
                          </button>
                        </div>
                        )}
                      </div>
                    ))}
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function ClubForm({
  club,
  busy,
  inline = false,
  onSave,
  onCancel,
}: {
  club?: ClubWithCoaches;
  busy: boolean;
  /** Правка в рядку списку — без власної картки. */
  inline?: boolean;
  onSave: (name: string, city: string, region: string | null) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(club?.name ?? '');
  const [city, setCity] = useState(club?.city ?? '');
  const [region, setRegion] = useState(club?.region ?? 'Київська область');
  // власна перевірка українською замість браузерної підказки мовою браузера (COACH-10)
  const [invalid, setInvalid] = useState<string | null>(null);
  return (
    <form
      className={inline ? 'club-form club-form--inline' : 'card club-form'}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length < 2) return setInvalid('Вкажіть назву клубу — щонайменше 2 символи.');
        if (city.trim().length < 2) return setInvalid('Вкажіть місто — щонайменше 2 символи.');
        setInvalid(null);
        onSave(name.trim(), city.trim(), region || null);
      }}
    >
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва клубу" aria-label="Назва клубу" maxLength={80} />
      <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Місто" aria-label="Місто" maxLength={60} />
      <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Область">
        {REGIONS.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn--primary" disabled={busy}>
        Зберегти
      </button>
      <button type="button" className="btn" onClick={onCancel}>
        Скасувати
      </button>
      {invalid && (
        <p className="error small" role="alert" style={{ flexBasis: '100%', margin: 0 }}>
          {invalid}
        </p>
      )}
    </form>
  );
}

/** Тестове нагадування про переоцінку (#11): бот надсилає його вам в особисті про вказаного гравця. */
function RerateTestSection() {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const name = await sendRerateTest(query.trim());
      setResult(`Надіслано вам у Telegram: нагадування про ${name}.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="superadmin-section">
      <h2>Тест: нагадування про переоцінку</h2>
      <p className="hint">
        Бот надішле вам в особисті таке саме повідомлення, як справжнє щотижневе нагадування, але про одного гравця. Кнопки «Без змін» і
        «Не граємо» в тесті нічого не змінюють, «Переоцінити» відкриває профіль гравця.
      </p>
      <form className="card add-admin" onSubmit={send}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Прізвище або @нік гравця" required />
        <button type="submit" className="btn btn--primary" disabled={busy || !query.trim()}>
          {busy ? 'Надсилаю…' : 'Надіслати мені'}
        </button>
      </form>
      {result && <p className="notice">{result}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
