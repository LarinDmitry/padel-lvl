import { fmtNum } from '../../lib/format';
import { SKILLS, type Skills } from '../../lib/skills';

export interface RadarSeries {
  name: string;
  /** Роль кольору: series-1 / series-2 / series-3; 4 — орієнтир (середнє категорії). */
  slot: 1 | 2 | 3 | 4;
  values: Skills;
  /** Пунктир без заливки — для орієнтира. */
  dashed?: boolean;
}

// Порядок категоріальних кольорів фіксований (dataviz): синій, помаранчевий, зелений; орієнтир — нейтральний сірий.
const COLORS: Record<RadarSeries['slot'], string> = { 1: '37 125 224', 2: '244 114 48', 3: '0 184 148', 4: '92 104 115' };

// Полотно 460×400 (1.15:1): центр, радіус шкали 0–10 і відступ підписів навичок.
const W = 460;
const H = 400;
const CX = W / 2;
const CY = H / 2 + 4;
const R = 132;
const LABEL_R = R + 16;

/** Точка на промені навички i для значення v (0–10); перший промінь — угору, далі за годинниковою стрілкою. */
function pt(i: number, v: number, r = R): [number, number] {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / SKILLS.length;
  const k = (v / 10) * r;
  return [CX + k * Math.cos(a), CY + k * Math.sin(a)];
}
const pts = (list: [number, number][]) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Пелюсткова діаграма навичок 1–10 (SVG) + таблиця значень для доступності. */
export function RadarChart({ series }: { series: RadarSeries[] }) {
  const shown = series.filter((s) => SKILLS.some(({ key }) => s.values[key] != null));

  return (
    <figure className="chart chart--radar">
      <div className="radar-canvas">
        <svg viewBox={`0 0 ${W} ${H}`} className="radar-svg" role="img" aria-label="Радар навичок гравця">
          {[2, 4, 6, 8, 10].map((v) => (
            <polygon key={v} className="radar-svg__ring" points={pts(SKILLS.map((_, i) => pt(i, v)))} />
          ))}
          {SKILLS.map((s, i) => {
            const [x, y] = pt(i, 10);
            return <line key={s.key} className="radar-svg__ring" x1={CX} y1={CY} x2={x} y2={y} />;
          })}

          {shown.map((s) => {
            const c = `rgb(${COLORS[s.slot]})`;
            // пропущені навички пропускаємо — сусідні точки з'єднуються напряму
            const dots = SKILLS.flatMap(({ key, label }, i) => (s.values[key] != null ? [{ key, label, p: pt(i, s.values[key]!) }] : []));
            return (
              <g key={s.name}>
                <polygon
                  points={pts(dots.map((d) => d.p))}
                  fill={s.dashed ? 'none' : `rgb(${COLORS[s.slot]} / 18%)`}
                  stroke={c}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '6 4' : undefined}
                  strokeLinejoin="round"
                />
                {dots.map((d) => (
                  <circle key={d.key} cx={d.p[0]} cy={d.p[1]} r={3.5} fill={c} stroke="#fff" strokeWidth={1}>
                    <title>{`${s.name} — ${d.label}: ${fmtNum(s.values[d.key], 1)}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}

          {/* підписи шкали поверх даних на білій підкладці — точки й заливка не ховають «4» (PARTNERS-12) */}
          {[2, 4, 6, 8, 10].map((v) => {
            const [, y] = pt(0, v);
            return (
              <g key={v} className="radar-svg__tick">
                <rect x={CX - 8} y={y - 6} width={16} height={12} rx={2} />
                <text x={CX} y={y + 3.5}>
                  {v}
                </text>
              </g>
            );
          })}
          {SKILLS.map((s, i) => {
            const [x, y] = pt(i, 10, LABEL_R);
            const dx = x - CX;
            const anchor = Math.abs(dx) < 1 ? 'middle' : dx > 0 ? 'start' : 'end';
            const dy = Math.abs(dx) < 1 ? (y < CY ? -2 : 12) : 4;
            return (
              <text key={s.key} className="radar-svg__label" x={x} y={y + dy} textAnchor={anchor}>
                {s.label}
              </text>
            );
          })}
        </svg>
        {shown.length > 0 && (
          <ul className="radar-legend">
            {shown.map((s) => (
              <li key={s.name}>
                <i style={{ background: s.dashed ? 'none' : `rgb(${COLORS[s.slot]} / 18%)`, borderColor: `rgb(${COLORS[s.slot]})`, borderStyle: s.dashed ? 'dashed' : 'solid' }} />
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </div>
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
                  {fmtNum(s.values[key], 1)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
