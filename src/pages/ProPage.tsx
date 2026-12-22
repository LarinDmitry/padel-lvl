import { useEffect, useState } from 'react';
import { TelegramLogin } from '../components/TelegramLogin';
import { track } from '../lib/analytics';
import { checkOrder, getProPlans, paymentsEnabled, startPayment, type OrderStatus, type ProPlan } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

const FEATURES: Array<[string, boolean, boolean]> = [
  ['Список гравців і пошук', true, true],
  ['Рівень від системи та самооцінка', true, true],
  ['Оцінка рівня гравця', true, true],
  ['Оцінка навичок інших гравців і відгуки про них', true, true],
  ['Запрошення гравця в Telegram', true, true],
  ['Позначка системи: самооцінка сильно не збігається з рівнем', true, true],
  ['Перевірка заявок на турнір списком', false, true],
  ['Позначки адміністраторів (занижує / завищує рівень)', false, true],
  ['Рейтинги Rankedin, УПФ, Racket ID, PADO, DropBall', false, true],
  ['Хто саме й яку оцінку поставив', false, true],
  ['Голос гравця', false, true],
  ['Історія рівня гравця (графік)', false, true],
  ['Самооцінка проти оцінок інших (графік)', false, true],
  ['Радар навичок і порівняння з іншим гравцем', false, true],
  ['Читання відгуків про гравців', false, true],
];

const STATUS_TEXT: Record<string, string> = {
  new: 'Готуємо рахунок…',
  created: 'Очікуємо оплату…',
  processing: 'Оплата обробляється…',
  hold: 'Оплата обробляється…',
  success: 'Оплату отримано — Pro увімкнено!',
  failure: 'Оплата не пройшла.',
  expired: 'Час на оплату минув.',
  reversed: 'Оплату повернуто.',
  error: 'Під час оплати сталася помилка. Якщо гроші списано — напишіть нам, розберемося.',
};

const uah = (kop: number) => `${(kop / 100).toLocaleString('uk-UA')} грн`;

export function ProPage({ order }: { order?: string }) {
  const { session, profile, isPro, refresh } = useAuth();
  const [plans, setPlans] = useState<ProPlan[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(null);

  useEffect(() => {
    getProPlans().then(setPlans).catch(() => setPlans([]));
    paymentsEnabled().then(setEnabled);
  }, []);

  // повернення зі сторінки оплати: перевіряємо статус, поки він не фінальний (вебхук може прийти трохи пізніше)
  useEffect(() => {
    if (!order || !session) return;
    let stop = false;
    let tries = 0;
    const tick = async () => {
      try {
        const st = await checkOrder(order);
        if (stop) return;
        setOrderStatus(st);
        if (st.status === 'success') return void refresh();
        if (['failure', 'expired', 'reversed', 'error'].includes(st.status)) return;
      } catch (e) {
        if (!stop) setError((e as Error).message);
        return;
      }
      if (++tries < 20 && !stop) setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [order, session, refresh]);

  const buy = async (plan: string) => {
    setBusy(plan);
    setError(null);
    try {
      track('pay_start', { plan });
      const { pageUrl } = await startPayment(plan);
      location.href = pageUrl; // сторінка оплати monobank; дані картки вводяться лише там
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const plansBlock = (
    <div className="tariffs">
      {plans.map((p) => (
        <div key={p.code} className={`tariff${p.code === 'year' ? ' tariff--best' : ''}`}>
          <b>{p.title}</b>
          <span className="tariff__price">{uah(p.amount)}</span>
          <span className="muted small">
            {p.days} днів{p.code === 'year' && plans.find((m) => m.code === 'month') ? ` · вигідніше на ${uah(plans.find((m) => m.code === 'month')!.amount * 12 - p.amount)}` : ''}
          </span>
          <button className="btn btn--primary" disabled={!enabled || !!busy} onClick={() => buy(p.code)}>
            {busy === p.code ? 'Переходимо до оплати…' : enabled ? 'Оплатити' : 'Оплата скоро'}
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <div className="page narrow">
      <h1>Підписка Pro</h1>
      <p>
        Free дає основне: рівень від системи, самооцінку та оцінювання. Pro відкриває всі зібрані дані про гравця, щоб
        організатор турніру міг швидко перевірити заявку.
      </p>

      <div className="table-scroll">
      <table className="sources plans">
        <thead>
          <tr>
            <th>Можливість</th>
            <th>Free</th>
            <th>Pro</th>
          </tr>
        </thead>
        <tbody>
          {FEATURES.map(([name, free, pro]) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="center">{free ? '✓' : '—'}</td>
              <td className="center">{pro ? '✓' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <div className="card pro-box">
        {!session ? (
          <>
            <p>Щоб оформити Pro, увійдіть через Telegram.</p>
            <TelegramLogin />
          </>
        ) : (
          <>
            {orderStatus && (
              <p className={orderStatus.status === 'success' ? 'ok' : orderStatus.status === 'failure' || orderStatus.status === 'error' ? 'error' : 'hint'}>
                <b>{STATUS_TEXT[orderStatus.status] ?? orderStatus.status}</b>
                {orderStatus.failure_reason && orderStatus.status !== 'success' ? ` (${orderStatus.failure_reason})` : ''}
              </p>
            )}
            {isPro && (
              <p>
                ✅ У вас активний <b>Pro</b>
                {profile?.is_superadmin
                  ? ' назавжди (суперадміністратор).'
                  : `${profile?.pro_until ? ` до ${fmtDate(profile.pro_until, false)}` : '.'} Можна продовжити — новий строк додасться після поточного.`}
              </p>
            )}
            {plansBlock}
            {!enabled && <p className="hint">Оплату карткою підключаємо — незабаром.</p>}
            <p className="hint small">
              Оплата на захищеній сторінці monobank (картка, Apple Pay, Google Pay). Ми не бачимо й не зберігаємо даних картки. Разова
              покупка без автосписань.
            </p>
            {error && <p className="error">{error}</p>}
          </>
        )}
        <p className="hint">Pro також може безкоштовно видати адміністрація проєкту — наприклад, організаторам турнірів.</p>
      </div>
    </div>
  );
}
