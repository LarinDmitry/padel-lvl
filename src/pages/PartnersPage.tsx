import { Suspense, lazy, useEffect, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { LevelBadge } from '../components/LevelBadge';
import { TelegramLogin } from '../components/TelegramLogin';
import { track } from '../lib/analytics';
import { useAuth } from '../lib/auth';
import { searchPartners, skillsFromArray, type PartnerCandidate, type PartnerResult } from '../lib/api';
import { fmtNum } from '../lib/format';
import { summarisePair } from '../lib/partners';
import { regionShort } from '../lib/regions';
import { href } from '../lib/router';
import type { Skills } from '../lib/skills';
import { telegramUrl } from '../lib/telegram';
// Chart.js вантажиться лише тоді, коли відкрито розбір пари
const RadarChart = lazy(() => import('../components/charts/RadarChart').then((m) => ({ default: m.RadarChart })));

/**
 * «Пошук партнера» (ідея 5): найсхожіші гравці своєї області за рівнем і навичками; далі гравці домовляються в Telegram.
 * Pro — 5 за оцінкою системи й 5 за самооцінкою з радаром і розбором пари; Free — пробний підбір 3 гравців раз на день.
 */
export function PartnersPage() {
  const { session, myPlayer, isPro, isSuperAdmin, loading } = useAuth();
  if (loading) return <p className="muted page">Завантаження…</p>;

  return (
    <div className="page narrow partners">
      <h1>Пошук партнера</h1>
      {/* гість і Free бачать, що спробувати можна безкоштовно, а повний підбір — у Pro (PARTNERS-10) */}
      {!(isPro || isSuperAdmin) && (
        <p className="hint">
          Безкоштовно — пробний підбір 3 гравців раз на день. Повний підбір із розбором пари — у <a href={href.pro()}>Pro</a>{' '}
          <span className="pro-tag pro-tag--inline">PRO</span>
        </p>
      )}
      <p className="muted">
        Гравці вашої області, найсхожіші на вас за рівнем і навичками. Схожість: рівень важить більше (різниця понад два
        ступені — не підходить), навички — трохи менше; якщо навичок для порівняння немає, схожість рахується лише за рівнем (до 78%). Контакти — у Telegram, домовляйтеся про гру напряму.
      </p>
      {!session ? (
        <div className="card stack">
          <p className="hint">Щоб шукати партнера, увійдіть через Telegram.</p>
          <TelegramLogin size="medium" />
        </div>
      ) : !myPlayer ? (
        <p className="card hint">
          Щоб шукати партнера, <a href={href.me()}>створіть свій профіль гравця</a> — підбір іде за вашим рівнем і навичками.
        </p>
      ) : isPro || isSuperAdmin ? (
        <ProSearch />
      ) : (
        <FreeTrial />
      )}
    </div>
  );
}

function ProSearch() {
  const [res, setRes] = useState<Extract<PartnerResult, { pro: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    searchPartners()
      .then((r) => {
        if (!r.pro) return;
        setRes(r);
        track('partner_search', { pro: true, found: r.system.length + r.self.length });
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!res) return <p className="muted">Підбираємо…</p>;

  const region = res.me.city ? regionShort(res.me.city) : null;
  return (
    <>
      <PartnerList
        title="За оцінкою системи"
        note={
          // без оцінок рівня пояснення про «ваш рівень» не потрібне — нижче вже є підказка (PARTNERS-08)
          res.me.sys == null
            ? undefined
            : `Ваш рівень системи ${fmtNum(res.me.sys, 2)} проти рівня системи інших; навички — середні оцінки інших гравців.`
        }
        empty={
          res.me.sys == null ? (
            <>
              У вас ще немає оцінок рівня. <a href={href.player(res.me.id)}>Попросіть партнерів оцінити вас</a> — і тут з'являться
              гравці, схожі за оцінками інших.
            </>
          ) : (
            `Поки нікого: немає гравців${region ? ` (${region})` : ''} з оцінками рівня в межах двох ступенів від вашого.`
          )
        }
        list={res.system}
        mine={skillsFromArray(res.me.sk_others)}
        mineLabel="Ви (оцінки інших)"
        noMine={
          <>
            Розбір пари з'явиться, коли ваші навички оцінять інші гравці — <a href={href.player(res.me.id)}>попросіть партнерів оцінити вас</a>.
          </>
        }
        noTheirs={(name) => `У гравця ${name} ще немає оцінок навичок від інших — розбір пари недоступний.`}
      />
      <PartnerList
        title="За самооцінкою"
        note="Ваша самооцінка проти самооцінки інших; навички — як гравці оцінили себе самі."
        empty={
          res.me.self_level == null ? (
            <>
              Ви ще не вказали самооцінку — <a href={href.me()}>додайте її в профілі</a>.
            </>
          ) : (
            `Поки нікого: немає гравців${region ? ` (${region})` : ''} із самооцінкою в межах двох ступенів від вашої.`
          )
        }
        list={res.self}
        mine={skillsFromArray(res.me.sk_self)}
        mineLabel="Ви (самооцінка)"
        noMine={
          <>
            Розбір пари з'явиться, коли ви вкажете самооцінку всіх шести навичок — <a href={href.me()}>у своєму профілі</a>.
          </>
        }
        noTheirs={(name) => `Гравець ${name} ще не вказав самооцінку всіх шести навичок — розбір пари недоступний.`}
      />
    </>
  );
}

function PartnerList(props: {
  title: string;
  note?: string;
  empty: React.ReactNode;
  list: PartnerCandidate[];
  mine: Skills | null;
  mineLabel: string;
  /** у вас немає навичок — пояснення один раз над списком, кнопок розбору немає (PARTNERS-09) */
  noMine: React.ReactNode;
  /** у партнера немає навичок — замість кнопки розбору */
  noTheirs: (name: string) => string;
}) {
  const { title, note, empty, list, mine, mineLabel, noMine, noTheirs } = props;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="card partners__list">
      <h2>{title}</h2>
      {note && <p className="hint">{note}</p>}
      {list.length === 0 ? (
        <>
          <p className="muted">{empty}</p>
          {/* порожня область — є що зробити, а не лише «поки нікого» (PARTNERS-13) */}
          <p className="hint small">
            Знаєте гравців зі своєї області? <a href={href.players()}>Додайте їх у базу</a> й попросіть оцінити одне одного — підбір
            оновлюється щоразу, коли ви відкриваєте сторінку.
          </p>
        </>
      ) : (
        <>
        {!mine && <p className="hint small">{noMine}</p>}
        <ul className="partners__rows">
          {list.map((c) => (
            <li key={c.id} className={`partners__item${open === c.id ? ' is-open' : ''}`}>
              <PartnerRow c={c} levelOnly={!mine || !c.skills}>
                {mine && c.skills ? (
                  <button type="button" className="btn btn--sm" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                    {open === c.id ? 'Згорнути' : 'Розбір пари'}
                  </button>
                ) : (
                  mine && <span className="muted small partners__nopair">{noTheirs(c.full_name)}</span>
                )}
              </PartnerRow>
              {open === c.id && <PairPanel mine={mine} mineLabel={mineLabel} partner={c} noSkills={noTheirs(c.full_name)} />}
            </li>
          ))}
        </ul>
        </>
      )}
    </section>
  );
}

function PartnerRow({ c, levelOnly, children }: { c: PartnerCandidate; levelOnly?: boolean; children?: React.ReactNode }) {
  return (
    <div className="partners__row">
      <Avatar src={c.photo_url} name={c.full_name} size={52} />
      <div className="partners__who">
        <a href={href.player(c.id)}>{c.full_name}</a>
        <span className="muted small">
          {c.city ? regionShort(c.city) : 'область не вказана'}
          {c.basis && ` · ${c.basis === 'system' ? 'за оцінкою системи' : 'за самооцінкою'}`}
        </span>
        <a className="small" href={telegramUrl(c.telegram)} target="_blank" rel="noreferrer">
          Написати @{c.telegram}
        </a>
      </div>
      <LevelBadge value={c.level} showExact={c.basis !== 'self' && !Number.isInteger(c.level)} />
      <span
        className="partners__score"
        title={levelOnly ? 'Навичок для порівняння немає — схожість лише за рівнем (не більше 78%)' : 'Схожість за рівнем і навичками'}
      >
        <b>{c.score}%</b>
        <span className="muted small">{levelOnly ? 'лише за рівнем' : 'схожість'}</span>
      </span>
      {children}
    </div>
  );
}

/** Радар «ви / партнер / пара» і підсумок пари з шаблонних фраз (правила — src/lib/partners.ts). */
function PairPanel({ mine, mineLabel, partner, noSkills }: { mine: Skills | null; mineLabel: string; partner: PartnerCandidate; noSkills: string }) {
  const theirs = skillsFromArray(partner.skills);
  const first = partner.full_name.split(' ')[1] ?? partner.full_name;
  const a = mine && theirs ? summarisePair(mine, theirs, first) : null;
  if (!mine || !theirs || !a) return <p className="hint partners__pair">{noSkills}</p>;
  return (
    <div className="partners__pair">
      <Suspense fallback={<p className="muted">Завантаження графіка…</p>}>
        <RadarChart
          series={[
            { name: mineLabel, slot: 1, values: mine },
            // лише прізвище: повне ім'я в шапці вузької таблиці рвалося посеред слова
            { name: partner.full_name.split(' ')[0], slot: 3, values: theirs },
            { name: 'Пара (середнє)', slot: 4, dashed: true, values: a.pair },
          ]}
        />
      </Suspense>
      <dl className="partners__analysis">
        <dt>Сильні сторони пари</dt>
        <dd>{a.strengths}</dd>
        <dt>Стиль пари</dt>
        <dd>{a.style.join(' ')}</dd>
        <dt>Розстановка</dt>
        <dd>{a.side}</dd>
        {a.tips.length > 0 && (
          <>
            <dt>Доповнюєте одне одного</dt>
            <dd>
              <ul className="partners__tips">
                {a.tips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {a.weak.length > 0 && (
          <>
            <dt>Над чим працювати разом</dt>
            <dd>
              <ul className="partners__tips">
                {a.weak.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function FreeTrial() {
  const [res, setRes] = useState<PartnerCandidate[] | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await searchPartners();
      if (r.pro) return;
      setRes(r.free);
      setRepeat(r.repeat);
      if (!r.repeat) track('partner_search', { pro: false, found: r.free.length });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="card partners__list">
        <h2>Пробний підбір</h2>
        {!res ? (
          <>
            <p className="hint">
              Раз на день безкоштовно — 3 гравці вашої області, найсхожіші за рівнем (оцінка системи, а якщо оцінок ще немає —
              самооцінка) і навичками.
            </p>
            <button className="btn btn--primary" disabled={busy} onClick={run}>
              {busy ? 'Підбираємо…' : 'Підібрати партнерів'}
            </button>
          </>
        ) : res.length === 0 ? (
          <>
            <p className="muted">Поки нікого: у вашій області немає гравців з рівнем у межах двох ступенів від вашого.</p>
            {/* спроба на сьогодні вже витрачена — кажемо, коли наступна (PARTNERS-07) */}
            <p className="hint">Новий підбір буде доступний завтра.</p>
          </>
        ) : (
          <>
            {repeat && <p className="hint">Це ваш сьогоднішній підбір — новий буде доступний завтра.</p>}
            <ul className="partners__rows">
              {res.map((c) => (
                <li key={c.id} className="partners__item">
                  <PartnerRow c={c} />
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <p className="error small">{error}</p>}
      </section>
      <section className="card partners__pro">
        <h2>
          Повний підбір <span className="pro-tag">PRO</span>
        </h2>
        <p className="hint">
          Підбір без обмежень: 5 найсхожіших за оцінкою системи й 5 за самооцінкою, радар навичок пари й розбір — сильні сторони
          пари, над чим працювати разом і де ви доповнюєте одне одного.
        </p>
        <a className="btn btn--primary" href={href.pro()} data-from="partners">
          Оформити Pro
        </a>
      </section>
    </>
  );
}
