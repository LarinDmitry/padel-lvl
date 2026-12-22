import { useState } from 'react';
import { fmtDate, fmtNum, pluralVotes } from '../../lib/format';
import { LEVELS, levelByValue } from '../../lib/levels';
import { systemScore } from '../../lib/score';
import { emptyStats } from '../../lib/types';
import type { VoteEvent } from '../../lib/api';

interface Point {
  at: Date;
  /** null — голосів не залишилося (лінія переривається). */
  score: number | null;
  votes: number;
}

/** Відновлює оцінку системи після кожної події журналу (останній голос кожного, хто голосує). */
export function replayHistory(events: VoteEvent[]): Point[] {
  const current = new Map<number, { level: number; admin: boolean }>();
  const points: Point[] = [];
  for (const e of events) {
    if (e.level == null) current.delete(e.voter_key);
    else current.set(e.voter_key, { level: e.level, admin: e.is_admin });
    const all = [...current.values()];
    const com = all.filter((v) => !v.admin);
    const adm = all.filter((v) => v.admin);
    const avg = (xs: typeof all) => (xs.length ? xs.reduce((s, v) => s + v.level, 0) / xs.length : null);
    const stats = { ...emptyStats(''), community_count: com.length, community_avg: avg(com), admin_count: adm.length, admin_avg: avg(adm), votes_count: all.length };
    const score = systemScore(stats);
    // перша точка — з першої оцінки; далі пишемо й «порожньо», щоб відкликання всіх голосів було видно
    if (score != null || points.length) points.push({ at: new Date(e.at), score, votes: all.length });
  }
  return points;
}

const W = 520;
const H = 220;
const M = { top: 14, right: 16, bottom: 28, left: 34 };
const DAY = 86_400_000;

interface DayPoint {
  /** Північ дня (місцевий час). */
  day: number;
  /** Рівень системи на кінець дня; null — до кінця дня оцінок не залишилося. */
  score: number | null;
  votes: number;
}

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Одна точка на день: значення на кінець дня (остання зміна за день). */
export function dailyHistory(points: Point[]): DayPoint[] {
  const out: DayPoint[] = [];
  for (const p of points) {
    const day = startOfDay(p.at.getTime());
    const last = out[out.length - 1];
    if (last && last.day === day) {
      last.score = p.score;
      last.votes = p.votes;
    } else out.push({ day, score: p.score, votes: p.votes });
  }
  return out;
}

/**
 * Плавна крива через точки без «перельотів» (монотонна кубічна інтерполяція, як d3.curveMonotoneX):
 * між двома днями лінія не йде вище більшого й нижче меншого значення.
 */
function smoothPath(pts: Array<[number, number]>): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const h: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / h[i]);
  }
  const t: number[] = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) t[i] = 0;
    else {
      const p = (m[i - 1] * h[i] + m[i] * h[i - 1]) / (h[i - 1] + h[i]);
      t[i] = Math.sign(m[i]) * Math.min(Math.abs(m[i - 1]), Math.abs(m[i]), 0.5 * Math.abs(p)) * 2;
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const k = h[i] / 3;
    d += `C${x0 + k},${y0 + t[i] * k} ${x1 - k},${y1 - t[i + 1] * k} ${x1},${y1}`;
  }
  return d;
}

/** Рівень системи по днях: плавна лінія між днями, коли змінювались оцінки. Вісь Y — категорії D…A. */
export function HistoryChart({ events }: { events: VoteEvent[] }) {
  // вибрана точка: торкання на телефоні, наведення чи фокус з клавіатури (PLAYER-UI-04)
  const [sel, setSel] = useState<number | null>(null);
  const days = dailyHistory(replayHistory(events));
  if (days.length === 0) return <p className="hint">Поки немає оцінок для графіка.</p>;

  const today = startOfDay(Date.now());
  const first = days[0].day;
  const lastDay = days[days.length - 1].day;
  // вісь — до сьогодні, але якщо після останньої зміни минуло набагато більше, ніж тривала історія,
  // обрізаємо хвіст, інакше всі точки стискаються біля лівого краю
  const tail = Math.max((lastDay - first) * 0.25, DAY);
  const end = Math.max(Math.min(today, lastDay + tail), lastDay);
  const t0 = first - DAY / 2;
  const t1 = end + DAY / 2;
  const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * (W - M.left - M.right);
  const y = (v: number) => M.top + ((9 - v) / 8) * (H - M.top - M.bottom);

  // відрізки без розривів: день без оцінок (null) перериває лінію
  const segments: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [];
  for (const p of days) {
    if (p.score == null) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else cur.push([x(p.day), y(p.score)]);
  }
  if (cur.length) segments.push(cur);

  const last = days[days.length - 1];
  const shown = days.filter((p): p is DayPoint & { score: number } => p.score != null);
  const bottom = H - M.bottom;

  // підписи дат: до 4 штук, без повторів
  const span = Math.round((end - first) / DAY);
  const steps = Math.min(3, span);
  const ticks = steps === 0 ? [first] : Array.from({ length: steps + 1 }, (_, i) => startOfDay(first + Math.round((span * i) / steps) * DAY));
  const fmtDay = (t: number) => fmtDate(new Date(t).toISOString(), false);
  const pointText = (p: { day: number; score: number; votes: number }) =>
    `${fmtDay(p.day)}: ${levelByValue(p.score)?.code} ${fmtNum(p.score, 1)} · ${pluralVotes(p.votes)}`;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Історія рівня системи">
        {LEVELS.map((l) => (
          <g key={l.value}>
            <line className="chart__grid" x1={M.left} x2={W - M.right} y1={y(l.value)} y2={y(l.value)} />
            <text className="chart__axis" x={M.left - 6} y={y(l.value) + 3.5} textAnchor="end">
              {l.code}
            </text>
          </g>
        ))}
        {ticks.map((t, i) => (
          <text
            key={i}
            className="chart__axis"
            x={x(t)}
            y={H - 8}
            textAnchor={ticks.length > 1 && i === 0 ? 'start' : ticks.length > 1 && i === ticks.length - 1 ? 'end' : 'middle'}
          >
            {new Date(t).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })}
          </text>
        ))}
        {segments.map((seg, i) => {
          const line = smoothPath(seg);
          const area = seg.length > 1 ? `${line}L${seg[seg.length - 1][0]},${bottom}L${seg[0][0]},${bottom}Z` : '';
          return (
            <g key={i}>
              {area && <path className="chart__area" d={area} />}
              <path className="chart__line" d={line} />
            </g>
          );
        })}
        {/* рівень тримається до сьогодні: пунктир від останнього дня */}
        {last.score != null && end > last.day && (
          <line className="chart__line chart__line--tail" x1={x(last.day)} x2={x(end)} y1={y(last.score)} y2={y(last.score)} />
        )}
        {shown.map((p, i) => (
          <g
            key={i}
            className={`chart__point${sel === i ? ' chart__point--on' : ''}`}
            tabIndex={0}
            role="button"
            aria-label={pointText(p)}
            onClick={() => setSel(i)}
            onMouseEnter={() => setSel(i)}
            onMouseLeave={() => setSel(null)}
            onFocus={() => setSel(i)}
            onBlur={() => setSel(null)}
          >
            <circle className="chart__hit" cx={x(p.day)} cy={y(p.score)} r={14} />
            <circle className="chart__dot" cx={x(p.day)} cy={y(p.score)} r={sel === i ? 6 : 4} />
          </g>
        ))}
        {sel != null && shown[sel] && (() => {
          const p = shown[sel];
          const text = pointText(p);
          const w = text.length * 6.1 + 16;
          const px = x(p.day);
          const py = y(p.score);
          const bx = Math.min(Math.max(px - w / 2, M.left), W - M.right - w);
          const by = py - 40 < M.top ? py + 14 : py - 40;
          return (
            <g className="chart__tip" pointerEvents="none">
              <rect x={bx} y={by} width={w} height={26} rx={6} />
              <text x={bx + w / 2} y={by + 17} textAnchor="middle">
                {text}
              </text>
            </g>
          );
        })()}
        {last.score != null ? (
          <text className="chart__label" x={W - M.right} y={Math.max(M.top + 10, y(last.score) - 8)} textAnchor="end">
            {levelByValue(last.score)?.code} {fmtNum(last.score, 1)}
          </text>
        ) : (
          <text className="chart__label" x={W - M.right} y={M.top + 12} textAnchor="end">
            зараз оцінок немає
          </text>
        )}
      </svg>
      <figcaption className="hint">Рівень системи на кінець кожного дня, коли змінювались оцінки. Торкніться точки (або наведіть на неї), щоб побачити деталі.</figcaption>
    </figure>
  );
}
