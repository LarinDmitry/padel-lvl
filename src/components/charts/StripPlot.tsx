import { fmtNum, plural } from '../../lib/format';
import { LEVELS, levelByValue } from '../../lib/levels';

interface Props {
  /** Оцінки інших гравців (1–9). */
  votes: number[];
  self: number | null;
  system: number | null;
}

const W = 520;
const H = 150;
const M = { left: 18, right: 18 };
const AXIS_Y = 112;

/**
 * Точкова діаграма: кожна оцінка — точка на шкалі D…A (однакові складаються стовпчиком),
 * самооцінка — помаранчевий ромб, рівень системи — вертикальна лінія.
 */
export function StripPlot({ votes, self, system }: Props) {
  if (votes.length === 0) return <p className="hint">Поки ніхто, крім самого гравця, рівень не оцінював.</p>;
  const x = (v: number) => M.left + ((v - 1) / 8) * (W - M.left - M.right);
  const stacks = new Map<number, number>();
  const dots = votes.map((v) => {
    const n = stacks.get(v) ?? 0;
    stacks.set(v, n + 1);
    return { v, cx: x(v), cy: AXIS_Y - 14 - n * 13 };
  });

  const higher = self == null ? 0 : votes.filter((v) => v > self).length;
  const lower = self == null ? 0 : votes.filter((v) => v < self).length;
  const same = self == null ? 0 : votes.filter((v) => v === self).length;
  const avgGap = self == null || !votes.length ? null : votes.reduce((s, v) => s + (v - self), 0) / votes.length;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Оцінки інших гравців проти самооцінки">
        <line className="chart__axisline" x1={M.left} x2={W - M.right} y1={AXIS_Y} y2={AXIS_Y} />
        {LEVELS.map((l) => (
          <text key={l.value} className="chart__axis" x={x(l.value)} y={AXIS_Y + 26} textAnchor="middle">
            {l.code}
          </text>
        ))}
        {system != null && (
          <g>
            <line className="chart__system" x1={x(system)} x2={x(system)} y1={8} y2={AXIS_Y} />
            <text className="chart__label" x={x(system) + 4} y={16}>
              {/* точне значення: лінія між C- і C — це 3,5, а не «C» (PLAYER-UI-06) */}
              система {fmtNum(system, 1)} · {levelByValue(system)?.code}
            </text>
          </g>
        )}
        {dots.map((d, i) => (
          <circle key={i} className="chart__vote" cx={d.cx} cy={d.cy} r={5.5}>
            <title>Оцінка {levelByValue(d.v)?.code}</title>
          </circle>
        ))}
        {self != null && (
          <g>
            <rect className="chart__self" x={x(self) - 6} y={AXIS_Y - 6} width={12} height={12} transform={`rotate(45 ${x(self)} ${AXIS_Y})`}>
              <title>Самооцінка {levelByValue(self)?.code}</title>
            </rect>
          </g>
        )}
      </svg>
      <figcaption className="chart__legend">
        <span>
          <i className="sw sw--vote" /> оцінки інших
        </span>
        <span>
          <i className="sw sw--self" /> самооцінка
        </span>
        <span>
          <i className="sw sw--system" /> система
        </span>
      </figcaption>
      {self != null && votes.length > 0 && (
        <p className="chart__summary">
          Вище за самооцінку: <b>{higher}</b> · нижче: <b>{lower}</b> · так само: <b>{same}</b>
          {avgGap != null && (
            <>
              {' '}
              · в середньому інші ставлять{' '}
              <b>
                {Math.abs(avgGap) < 0.25 ? 'так само' : `на ${steps(Math.abs(avgGap))} ${avgGap > 0 ? 'вище' : 'нижче'}`}
              </b>
            </>
          )}
        </p>
      )}
    </figure>
  );
}

/** «1 ступінь», «2 ступені», «1,3 ступеня» — на скільки ступенів шкали (TEXTS-07). */
function steps(x: number): string {
  const v = fmtNum(x, 1);
  return `${v} ${v.includes(',') ? 'ступеня' : plural(Number(v), ['ступінь', 'ступені', 'ступенів'])}`;
}
