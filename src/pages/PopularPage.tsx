import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { CupIcon } from '../components/PopularCup';
import { LevelBadge } from '../components/LevelBadge';
import { track } from '../lib/analytics';
import { getPopular, type PopularEntry, type PopularGender, type PopularLetter, type PopularPeriod } from '../lib/api';
import { plural } from '../lib/format';
import { href } from '../lib/router';

// «Популярні» (ідея 1): топ-3 гравців за переглядами профілю в кожній категорії D/C/B/A. Сторінка публічна.
const LETTERS: PopularLetter[] = ['D', 'C', 'B', 'A'];
const PERIODS: { v: PopularPeriod; label: string; note: string }[] = [
  { v: 'week', label: 'Тиждень', note: 'останні 7 днів' },
  { v: 'month', label: 'Місяць', note: 'останні 30 днів' },
];
const GENDERS: { v: PopularGender; label: string }[] = [
  { v: 'all', label: 'Усі' },
  { v: 'm', label: 'Чоловіки' },
  { v: 'f', label: 'Жінки' },
];

export function PopularPage() {
  const [period, setPeriod] = useState<PopularPeriod>('week');
  const [gender, setGender] = useState<PopularGender>('all');
  const [letter, setLetter] = useState<PopularLetter | null>(null);
  const [rows, setRows] = useState<PopularEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setError(null);
    getPopular(period, gender)
      .then((r) => alive && setRows(r))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [period, gender]);

  // Вкладка за замовчуванням — перша категорія, де хтось є (поки майже всі гравці в C).
  const active: PopularLetter = letter ?? (rows ? (LETTERS.find((l) => rows.some((r) => r.letter === l)) ?? 'C') : 'C');
  const top = useMemo(() => (rows ?? []).filter((r) => r.letter === active), [rows, active]);

  useEffect(() => {
    if (rows) track('popular_open', { category: active, period, gender });
  }, [rows, active, period, gender]);

  return (
    <div className="page narrow popular">
      <h1>Популярні гравці</h1>
      <p className="muted">
        Чиї профілі найчастіше відкривають. Один браузер дає гравцю не більше одного перегляду на добу; перегляди власного
        профілю не рахуються.
      </p>

      <div className="popular__filters">
        <div className="seg" role="tablist" aria-label="Категорія">
          {LETTERS.map((l) => (
            <button key={l} role="tab" aria-selected={active === l} className={active === l ? 'is-on' : ''} onClick={() => setLetter(l)}>
              {l}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Стать">
          {GENDERS.map((g) => (
            <button key={g.v} aria-pressed={gender === g.v} className={gender === g.v ? 'is-on' : ''} onClick={() => setGender(g.v)}>
              {g.label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Період">
          {PERIODS.map((p) => (
            <button key={p.v} aria-pressed={period === p.v} className={period === p.v ? 'is-on' : ''} onClick={() => setPeriod(p.v)} title={p.note}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <section className="card popular__list" aria-live="polite">
        <h2>
          Категорія {active} · {PERIODS.find((p) => p.v === period)!.note}
        </h2>
        {error ? (
          <p className="error">{error}</p>
        ) : !rows ? (
          <p className="muted">Завантаження…</p>
        ) : top.length === 0 ? (
          <p className="muted popular__empty">
            Поки порожньо: у цій категорії ще ніхто не набрав переглядів. У топ потрапляють гравці з рівнем системи (від 3
            оцінок).
          </p>
        ) : (
          <ol className="popular__rows">
            {top.map((r) => (
              <li key={r.player_id} className={`popular__row popular__row--${r.place}`}>
                <CupIcon place={r.place} size={40} title={`Топ-${r.place}`} />
                <Avatar src={r.photo_url} name={r.full_name} size={52} />
                <div className="popular__who">
                  <a href={href.player(r.player_id)}>{r.full_name}</a>
                  <span className="muted small">
                    {r.views} {plural(r.views, ['перегляд', 'перегляди', 'переглядів'])} <Move place={r.place} prev={r.prev_place} />
                  </span>
                </div>
                <LevelBadge value={r.system} showExact />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

/** Зміна місця проти попереднього такого самого періоду. */
function Move({ place, prev }: { place: number; prev: number | null }) {
  if (prev == null) return <span className="move move--new" title="Минулого періоду не був у топ-3">новий у топі</span>;
  if (prev === place) return <span className="move" title="Те саме місце, що й минулого періоду">=</span>;
  const up = prev > place;
  return (
    <span className={`move move--${up ? 'up' : 'down'}`} title={`Минулого періоду — ${prev}-е місце`}>
      {up ? '▲' : '▼'} {Math.abs(prev - place)}
    </span>
  );
}
