import { useEffect, useState } from 'react';
import { addAdmin, grantPro, listAdmins, listPlayers, listPro, removeAdmin, revokePro, updatePlayer, uploadPhoto, type AdminEntry, type ProEntry } from '../lib/api';
import { listOrders, paymentsEnabled, setPaymentsEnabled, type OrderEntry } from '../lib/api';
import { botWebhook, type BotWebhookState } from '../lib/api';
import { recompressPhoto } from '../lib/image';
import { useAuth } from '../lib/auth';
import { AnalyticsPanel } from '../components/AnalyticsPanel';
import { TestAccounts } from '../components/TestAccounts';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { reportError } from '../lib/sentry';
import { normalizeTelegram } from '../lib/telegram';

/** Суперадмін призначає й знімає адміністраторів за Telegram-ніком. */
export function SuperAdminPage() {
  const { isSuperAdmin, refresh } = useAuth();
  const [admins, setAdmins] = useState<AdminEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [nick, setNick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listAdmins()
      .then(setAdmins)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    if (isSuperAdmin) void load();
  }, [isSuperAdmin]);

  if (!isSuperAdmin) return <p className="page muted">Сторінка доступна лише суперадміністратору.</p>;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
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
    });
  };

  return (
    <div className="page narrow">
      <h1>Суперадмін</h1>
      <AnalyticsPanel />
      <section className="superadmin-section">
      <div className="row between">
        <h2>Адміністратори</h2>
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
                        onClick={() => run(() => removeAdmin(a.telegram))}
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
      <ProSection />
      <PaymentsSection />
      <PhotosSection />
      <BotSection />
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
      <section className="superadmin-section">
        <h2>Тестові акаунти</h2>
        <p className="hint">
          Вхід без Telegram, щоб перевірити, що бачить кожна роль. Pro й права адміністратора їм видаються тут, як звичайним
          користувачам. Тестових гравців бачать лише тестові акаунти й суперадмін; оцінювати й коментувати вони можуть лише
          одне одного. Повернутися до свого акаунта — у жовтій смузі вгорі.
        </p>
        <TestAccounts />
      </section>
    </div>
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

const SOURCE_LABEL: Record<ProEntry['source'], string> = { payment: 'оплата', promo: 'промо', test: 'тест' };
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
      await grantPro(tg, days, note);
      setNick('');
      setNote('');
      setAdding(false);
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
      {!subs && !error && <p className="muted">Завантаження…</p>}
      {subs && subs.length === 0 && <p className="muted">Активних підписок немає.</p>}
      {subs && subs.length > 0 && (
        <div className="table-wrap">
          <table className="players">
            <thead>
              <tr>
                <th>Користувач</th>
                <th>Джерело</th>
                <th>Видано</th>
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
                    <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => run(() => revokePro(s.id))}>
                      Скасувати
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

/** Перетиснути старі фото (JPEG/PNG будь-якого розміру) у WebP 400×400, щоб не роздувати сховище й трафік. */
function PhotosSection() {
  const [todo, setTodo] = useState<Array<{ id: string; full_name: string; photo_url: string }> | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = () =>
    listPlayers(false).then((ps) => setTodo(ps.filter((p) => p.photo_url && !p.photo_url.endsWith('.webp'))));
  useEffect(() => {
    void load();
  }, []);

  const run = async () => {
    if (!todo) return;
    setBusy(true);
    setLog([]);
    const done = new Map<string, string>(); // те саме старе фото в кількох гравців — перетискаємо один раз
    for (const p of todo) {
      try {
        let url = done.get(p.photo_url);
        if (!url) {
          const blob = await recompressPhoto(p.photo_url);
          url = await uploadPhoto(blob);
          done.set(p.photo_url, url);
          setLog((l) => [...l, `${p.full_name}: ${Math.round(blob.size / 1024)} КБ`]);
        }
        await updatePlayer(p.id, { photo_url: url });
      } catch (e) {
        setLog((l) => [...l, `${p.full_name}: помилка — ${(e as Error).message}`]);
      }
    }
    setBusy(false);
    void load();
  };

  return (
    <section className="superadmin-section">
      <h2>Фото</h2>
      <p className="hint">Нові фото одразу зберігаються у WebP 400×400. Тут можна перетиснути старі (JPEG великого розміру).</p>
      {todo === null ? (
        <p className="muted">Завантаження…</p>
      ) : todo.length === 0 ? (
        <p className="ok">Усі фото вже у WebP.</p>
      ) : (
        <button className="btn btn--primary" disabled={busy} onClick={run}>
          {busy ? 'Стискаю…' : `Оптимізувати фото (${todo.length})`}
        </button>
      )}
      {log.length > 0 && (
        <ul className="small muted">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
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
        monobank, разова покупка: 250 грн / 31 день, 2500 грн / 365 днів. Вмикайте, коли в секретах Supabase є MONO_TOKEN і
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
