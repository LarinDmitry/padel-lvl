import { fmtDate, fmtNum } from '../../lib/format';
import { LEVELS, levelByValue } from '../../lib/levels';
import { systemScore } from '../../lib/score';
import { emptyStats } from '../../lib/types';
import type { VoteEvent } from '../../lib/api';

interface Point {
  at: Date;
  /** null — голосов не осталось (линия прерывается). */
  score: number | null;
  votes: number;
}

/** Восстанавливает оценку системы после каждого события журнала (последний голос каждого голосующего). */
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
    // первая точка — с первой оценки; дальше пишем и «пусто», чтобы отзыв всех голосов был виден
    if (score != null || points.length) points.push({ at: new Date(e.at), score, votes: all.length });
  }
  return points;
}

const W = 520;
const H = 220;
const M = { top: 12, right: 16, bottom: 28, left: 34 };

/** Ступенчатая линия уровня системы во времени. Ось Y — категории D…A. */
export function HistoryChart({ events }: { events: VoteEvent[] }) {
  const points = replayHistory(events);
  if (points.length === 0) return <p className="hint">Поки немає оцінок для графіка.</p>;

  const now = Date.now();
  const t0 = points[0].at.getTime();
  const tLast = points[points.length - 1].at.getTime();
  // ось — до «сейчас», но если после последнего изменения прошло намного больше, чем длилась история,
  // обрезаем хвост, иначе все точки сжимаются у левого края
  const tail = Math.max((tLast - t0) * 0.25, 60_000);
  const t1 = Math.max(Math.min(now, tLast + tail), t0 + 60_000);
  const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * (W - M.left - M.right);
  const y = (v: number) => M.top + ((9 - v) / 8) * (H - M.top - M.bottom);

  // ступенька: значение держится до следующего события; null — разрыв линии
  let d = '';
  let open = false;
  for (const p of points) {
    const px = x(p.at.getTime());
    if (p.score == null) {
      if (open) d += `H${px}`;
      open = false;
      continue;
    }
    const py = y(p.score);
    d += open ? `H${px}V${py}` : `M${px},${py}`;
    open = true;
  }
  if (open) d += `H${x(t1)}`;

  const days = (t1 - t0) / 86_400_000;
  const fmtTick = (t: number) => fmtDate(new Date(t).toISOString(), days < 2);
  const ticks = [t0, t0 + (t1 - t0) / 2, t1].filter((t, i, a) => i === 0 || fmtTick(t) !== fmtTick(a[i - 1]));
  const last = points[points.length - 1];
  const shown = points.filter((p): p is Point & { score: number } => p.score != null);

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
          <text key={i} className="chart__axis" x={x(t)} y={H - 8} textAnchor={i === 0 ? 'start' : t === t1 ? 'end' : 'middle'}>
            {fmtTick(t)}
          </text>
        ))}
        <path className="chart__line" d={d} />
        {shown.map((p, i) => (
          <circle key={i} className="chart__dot" cx={x(p.at.getTime())} cy={y(p.score)} r={4}>
            <title>{`${fmtDate(p.at.toISOString(), true)}: ${levelByValue(p.score)?.code} (${fmtNum(p.score)}), оцінок ${p.votes}`}</title>
          </circle>
        ))}
        {last.score != null ? (
          <text className="chart__label" x={W - M.right} y={y(last.score) - 8} textAnchor="end">
            {levelByValue(last.score)?.code} {fmtNum(last.score, 1)}
          </text>
        ) : (
          <text className="chart__label" x={W - M.right} y={M.top + 12} textAnchor="end">
            зараз оцінок немає
          </text>
        )}
      </svg>
      <figcaption className="hint">Рівень системи після кожної зміни оцінок. Наведіть на точку, щоб побачити дату.</figcaption>
    </figure>
  );
}
