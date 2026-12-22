import { useEffect, useState } from 'react';
import { TelegramLogin } from '../components/TelegramLogin';
import { track } from '../lib/analytics';
import { checkOrder, getProPlans, paymentsEnabled, startPayment, type OrderStatus, type ProPlan } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, plural } from '../lib/format';

// Що дає кожен план (PROPAGE-02). Значення — '✓', '—' або короткий текст. Адмін — адміністратор турнірів:
// роль видає проєкт; Pro до неї не входить, але частина даних, потрібних для перевірки заявок, адміну відкрита.
// Адмін: null — так само, як у безкоштовному плані (показуємо те саме значення).
type Cell = string;
const FEATURES: Array<[string, Cell, Cell, Cell | null]> = [
  ['Список гравців, пошук, рівень від системи та самооцінка', '✓', '✓', '✓'],
  ['Оцінка рівня й навичок інших гравців, відгуки', '✓', '✓', '✓'],
  ['Запрошення гравця й прохання оцінити вас у Telegram', '✓', '✓', '✓'],
  ['Позначка системи: самооцінка сильно не збігається з рівнем', '✓', '✓', '✓'],
  ['Перегляди вашого профілю', 'число за тиждень', '7 і 30 днів, графік', null],
  ['Пошук партнера', '3 гравці раз на день', '5 за системою + 5 за самооцінкою, розбір пари', null],
  ['Популярні гравці (топ-3 за переглядами в кожній категорії)', '—', '✓', '—'],
  ['Місце гравця в рейтингу категорії та області', 'лише своє', '✓', 'лише своє'],
  ['Моя картка — картинка гравця для соцмереж', '—', '✓', '—'],
  ['Перевірка заявок на турнір списком (на сайті й у боті)', '—', '✓', '✓'],
  ['Рейтинги Rankedin, УПФ, Racket ID, PADO, DropBall', '—', '✓', '—'],
  ['Хто саме й яку оцінку поставив', '—', '✓', '—'],
  ['Голос гравця', '—', '✓', '—'],
  ['Історія рівня гравця (графік)', '—', '✓', '—'],
  ['Самооцінка проти оцінок інших (графік)', '—', '✓', '—'],
  ['Навички: радар, порівняння з іншим гравцем і з середнім категорії', '—', '✓', '—'],
  ['Читання відгуків про гравців', '—', '✓', '✓'],
  ['Позначки адміністраторів (занижує / завищує рівень)', '—', 'бачить', 'бачить і ставить'],
  ['Редагування посилань на рейтинги будь-якого гравця', '—', '—', '✓'],
  ['Модерація відгуків', '—', '—', '✓'],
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
  // замовлення з адреси не вдалося перевірити (не знайдено чи сервіс оплати недоступний) — PROPAGE-04
  const [orderError, setOrderError] = useState(false);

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
        if (!stop) setOrderError(true);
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
            {p.days} {plural(p.days, ['день', 'дні', 'днів'])}{p.code === 'year' && plans.find((m) => m.code === 'month') ? ` · вигідніше на ${uah(plans.find((m) => m.code === 'month')!.amount * 12 - p.amount)}` : ''}
          </span>
          {/* поки оплату не ввімкнено — нейтральна сіра плашка, а не бліда кнопка (PROPAGE-07) */}
          <button className={enabled ? 'btn btn--primary' : 'btn btn--soon'} disabled={!enabled || !!busy} onClick={() => buy(p.code)}>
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
        Безкоштовно доступне основне: рівень від системи, самооцінку та оцінювання. Pro відкриває всі зібрані дані про гравців — для
        гравця це пошук партнера, популярні гравці, перегляди профілю й картка, для організатора турніру — перевірка заявок,
        рейтинги з інших сервісів і хто як оцінив. Адміністратор турнірів — окрема роль, її видає проєкт.
      </p>

      <div className="table-scroll" tabIndex={0} role="region" aria-label="Порівняння можливостей">
      <table className="sources plans">
        <thead>
          <tr>
            <th>Можливість</th>
            <th>Безкоштовно</th>
            <th>Pro</th>
            <th title="Адміністратор турнірів">Адмін</th>
          </tr>
        </thead>
        <tbody>
          {FEATURES.map(([name, free, pro, admin]) => (
            <tr key={name}>
              <td>{name}</td>
              {[free, pro, admin ?? free].map((v, i) => (
                <td key={i} className={`center${v.length > 1 ? ' small' : ''}`}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <div className="card pro-box">
        {!session ? (
          <>
            {plans.length > 0 && (
              <div className="tariffs">
                {plans.map((p) => (
                  <div key={p.code} className={`tariff${p.code === 'year' ? ' tariff--best' : ''}`}>
                    <b>{p.title}</b>
                    <span className="tariff__price">{uah(p.amount)}</span>
                    <span className="muted small">{p.days} {plural(p.days, ['день', 'дні', 'днів'])}</span>
                  </div>
                ))}
              </div>
            )}
            <p>
              {order
                ? 'Щоб побачити стан оплати й оформити Pro, увійдіть через Telegram.'
                : 'Щоб оформити Pro, увійдіть через Telegram — оплата після входу.'}
            </p>
            <TelegramLogin />
          </>
        ) : (
          <>
            {orderError && !orderStatus && (
              <p className="hint">
                <b>Не вдалося знайти це замовлення.</b>{' '}
                {isPro ? 'Ваш Pro діє — з ним усе гаразд. ' : ''}Якщо ви оплатили, а Pro не з'явився, напишіть нам у Telegram{' '}
                <a href="https://t.me/larin_dmytro" target="_blank" rel="noopener noreferrer">
                  @larin_dmytro
                </a>{' '}
                — розберемося.
              </p>
            )}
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
                  : `${profile?.pro_until ? ` до ${fmtDate(profile.pro_until, false)}` : '.'}${enabled ? ' Можна продовжити — новий строк додасться після поточного.' : ' Продовжити можна буде, щойно підключимо оплату.'}`}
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
