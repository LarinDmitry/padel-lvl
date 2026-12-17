import { SKILLS, type Skills } from '../../lib/skills';

export interface RadarSeries {
  name: string;
  /** Роль цвета: series-1 / series-2 / series-3. */
  slot: 1 | 2 | 3;
  values: Skills;
}

const SIZE = 320;
const C = SIZE / 2;
const R = 112;

/** Лепестковая диаграмма навыков 1–10; несколько игроков накладываются полупрозрачно. */
export function RadarChart({ series }: { series: RadarSeries[] }) {
  const n = SKILLS.length;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i: number, v: number) => [C + Math.cos(angle(i)) * (v / 10) * R, C + Math.sin(angle(i)) * (v / 10) * R];
  const shown = series.filter((s) => SKILLS.some(({ key }) => s.values[key] != null));

  return (
    <figure className="chart chart--radar">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="Навички гравця">
        {[2, 4, 6, 8, 10].map((v) => (
          <polygon key={v} className="chart__grid" points={SKILLS.map((_, i) => pt(i, v).join(',')).join(' ')} fill="none" />
        ))}
        {SKILLS.map((s, i) => {
          const [ex, ey] = pt(i, 10);
          const [lx, ly] = pt(i, 12.3);
          return (
            <g key={s.key}>
              <line className="chart__grid" x1={C} y1={C} x2={ex} y2={ey} />
              <text className="chart__axis" x={lx} y={ly + 4} textAnchor={Math.abs(lx - C) < 4 ? 'middle' : lx > C ? 'start' : 'end'}>
                {s.label}
              </text>
            </g>
          );
        })}
        {shown.map((s) => (
          <g key={s.name} className={`radar radar--${s.slot}`}>
            <polygon points={SKILLS.map(({ key }, i) => pt(i, s.values[key] ?? 0).join(',')).join(' ')} />
            {SKILLS.map(({ key, label }, i) =>
              s.values[key] == null ? null : (
                <circle key={key} cx={pt(i, s.values[key]!)[0]} cy={pt(i, s.values[key]!)[1]} r={4}>
                  <title>{`${s.name} · ${label}: ${s.values[key]}`}</title>
                </circle>
              ),
            )}
          </g>
        ))}
      </svg>
      {shown.length > 1 && (
        <figcaption className="chart__legend">
          {shown.map((s) => (
            <span key={s.name}>
              <i className={`sw sw--s${s.slot}`} /> {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <table className="radar-table">
        <thead>
          <tr>
            <th />
            {shown.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SKILLS.map(({ key, label }) => (
            <tr key={key}>
              <td>{label}</td>
              {shown.map((s) => (
                <td key={s.name} className="num">
                  {s.values[key] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
