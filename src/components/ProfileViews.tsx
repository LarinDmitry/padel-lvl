import { useEffect, useState } from 'react';
import { getProfileViews, type ProfileViews as Views } from '../lib/api';
import { plural } from '../lib/format';
import { href } from '../lib/router';

// «Перегляди профілю» (ідея 1) — бачить лише власник. Free: число за тиждень і замок; Pro: 7/30 днів і графік по днях.
const times = (n: number) => `${n} ${plural(n, ['раз', 'рази', 'разів'])}`;

export function ProfileViews({ playerId }: { playerId: string }) {
  const [v, setV] = useState<Views | null>(null);
  useEffect(() => {
    let alive = true;
    getProfileViews(playerId)
      .then((r) => alive && setV(r))
      .catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
  }, [playerId]);
  if (!v) return null;

  if (!v.pro) {
    return (
      <div className="views views--free">
        <span className="views__title">Перегляди профілю</span>
        <span>
          {v.week > 0 ? (
            <>
              👁 Ваш профіль переглянули <b>{times(v.week)}</b> за тиждень
            </>
          ) : (
            <>👁 Цього тижня ваш профіль ще не переглядали</>
          )}
        </span>
        {/* замок поза посиланням — щоб підкреслення не тягнулося під емодзі (PLAYER-UI-11) */}
        <span className="views__lock">
          <span aria-hidden="true">🔒 </span>
          <a href={href.pro()} data-from="profile_views">
            Деталі в Pro
          </a>
        </span>
      </div>
    );
  }

  const diff = v.week - v.prev_week;
  return (
    <div className="views">
      <span className="views__title">Перегляди профілю</span>
      <div className="views__nums">
        <span>
          👁 <b>{v.week}</b> за 7 днів
          {diff !== 0 && (
            <span className={`move move--${diff > 0 ? 'up' : 'down'}`} title="Проти попередніх 7 днів">
              {' '}
              {diff > 0 ? '▲' : '▼'} {Math.abs(diff)}
            </span>
          )}
        </span>
        <span>
          <b>{v.month}</b> за 30 днів
        </span>
      </div>
      {/* переглядів ще не було — текст замість порожнього графіка з «макс. 1» (POPULAR-03) */}
      {v.month > 0 ? <ViewsChart daily={v.daily} /> : <p className="hint small">Поки що профіль ніхто не переглядав — поділіться посиланням на нього.</p>}
    </div>
  );
}

/** Стовпчики по днях за 30 днів: один ряд, тож без легенди; підказка — на кожному стовпчику. */
function ViewsChart({ daily }: { daily: { day: string; n: number }[] }) {
  const max = Math.max(1, ...daily.map((d) => d.n));
  const W = 300;
  const H = 64;
  const step = W / daily.length;
  const bw = step - 2; // 2px проміжок між стовпчиками
  const fmt = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
  return (
    <figure className="views__chart">
      <svg viewBox={`0 0 ${W} ${H + 14}`} role="img" aria-label="Перегляди профілю по днях за 30 днів">
        <line x1="0" x2={W} y1={H + 0.5} y2={H + 0.5} className="views__axis" />
        {daily.map((d, i) => {
          const h = d.n ? Math.max(3, (d.n / max) * (H - 14)) : 0;
          const x = i * step + 1;
          return (
            <g key={d.day} className="views__bar">
              <title>{`${fmt(d.day)}: ${times(d.n)}`}</title>
              <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
              {h > 0 && <path d={barPath(x, H, bw, h)} />}
            </g>
          );
        })}
        <text x="0" y={H + 12} className="views__tick">
          {fmt(daily[0].day)}
        </text>
        <text x={W} y={H + 12} textAnchor="end" className="views__tick">
          сьогодні
        </text>
        <text x={W} y="9" textAnchor="end" className="views__tick">
          макс. {max}
        </text>
      </svg>
    </figure>
  );
}

/** Стовпчик із заокругленим верхом (до 4px) і прямим низом на осі. */
function barPath(x: number, base: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  const y = base - h;
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}
