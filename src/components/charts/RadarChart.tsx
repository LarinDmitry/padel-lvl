import { Chart as ChartJS, Filler, Legend, LineElement, PointElement, RadialLinearScale, Tooltip, type ChartOptions } from 'chart.js';
import { Radar } from 'react-chartjs-2';
import { fmtNum } from '../../lib/format';
import { SKILLS, type Skills } from '../../lib/skills';

// Реєструємо лише те, що потрібно радару (tree-shaking Chart.js).
ChartJS.register(RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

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

const OPTIONS: ChartOptions<'radar'> = {
  responsive: true,
  maintainAspectRatio: true,
  aspectRatio: 1.15,
  animation: { duration: 300 },
  scales: {
    r: {
      min: 0,
      max: 10,
      // підписи шкали поверх даних на білій підкладці — точки й заливка не ховають «4» (PARTNERS-12)
      ticks: { stepSize: 2, z: 1, showLabelBackdrop: true, backdropColor: 'rgb(255 255 255 / 80%)', backdropPadding: 1, color: '#5c6873', font: { size: 10 } },
      grid: { color: '#e3e8ec' },
      angleLines: { color: '#e3e8ec' },
      pointLabels: { color: '#14202b', font: { size: 12, weight: 600 } },
    },
  },
  plugins: {
    legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 12, color: '#14202b', padding: 14 } },
    tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.formattedValue}` } },
  },
  elements: { line: { borderWidth: 2 }, point: { radius: 3.5, hoverRadius: 6 } },
};

/** Пелюсткова діаграма навичок 1–10 (Chart.js) + таблиця значень для доступності. */
export function RadarChart({ series }: { series: RadarSeries[] }) {
  const shown = series.filter((s) => SKILLS.some(({ key }) => s.values[key] != null));

  const data = {
    labels: SKILLS.map((s) => s.label),
    datasets: shown.map((s) => ({
      label: s.name,
      data: SKILLS.map(({ key }) => s.values[key]),
      borderColor: `rgb(${COLORS[s.slot]})`,
      backgroundColor: `rgb(${COLORS[s.slot]} / 18%)`,
      pointBackgroundColor: `rgb(${COLORS[s.slot]})`,
      pointBorderColor: '#fff',
      fill: !s.dashed,
      borderDash: s.dashed ? [6, 4] : undefined,
      spanGaps: true,
    })),
  };

  return (
    <figure className="chart chart--radar">
      <div className="radar-canvas">
        <Radar data={data} options={OPTIONS} aria-label="Радар навичок гравця" role="img" />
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
