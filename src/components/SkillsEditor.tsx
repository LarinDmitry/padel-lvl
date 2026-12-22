import { useRef, useState } from 'react';
import { SKILLS, type Skills } from '../lib/skills';

const SIZE = 340;
// поля ліворуч і праворуч під підписи навичок: «Психологія», «Техніка» не вилазять за картку (RATE-F-02)
const PAD = 58;
const C = SIZE / 2;
const R = 118;
const N = SKILLS.length;
const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / N;
const pt = (i: number, v: number): [number, number] => [C + Math.cos(angle(i)) * (v / 10) * R, C + Math.sin(angle(i)) * (v / 10) * R];

type Key = (typeof SKILLS)[number]['key'];

/**
 * Оцінка навичок кліком по радару: промінь — навичка, відстань від центру — рівень 1–10.
 * Миша показує, що буде вибрано; на телефоні — просто тап. З клавіатури: Tab по навичках, стрілки ±1, Delete — прибрати.
 */
export function SkillsEditor({ value, onChange }: { value: Skills; onChange: (v: Skills) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ i: number; level: number } | null>(null);
  const [focused, setFocused] = useState<number | null>(null);

  // координати вказівника → (навичка, рівень)
  const locate = (clientX: number, clientY: number) => {
    const box = svg.current!.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * (SIZE + 2 * PAD) - PAD - C;
    const y = ((clientY - box.top) / box.height) * SIZE - C;
    const dist = Math.hypot(x, y);
    if (dist > R * 1.12) return null; // за межами радара (підписи) — не вибираємо
    let a = Math.atan2(y, x) + Math.PI / 2;
    if (a < 0) a += 2 * Math.PI;
    const i = Math.round(a / ((2 * Math.PI) / N)) % N;
    const level = Math.min(10, Math.max(1, Math.round((dist / R) * 10)));
    return { i, level };
  };

  const set = (k: Key, v: number | null) => onChange({ ...value, [k]: v });

  const filled = SKILLS.map(({ key }, i) => (value[key] != null ? pt(i, value[key]!) : null));
  const allSet = filled.every(Boolean);

  return (
    <div className="radar-input">
      <p className="hint small">
        Натискайте на радар: промінь — навичка; чим далі від центру, тим вищий рівень (1–10). Змінити — натисніть ще раз в іншому місці.
      </p>
      <svg
        ref={svg}
        viewBox={`${-PAD} 0 ${SIZE + 2 * PAD} ${SIZE}`}
        className="radar-input__svg"
        onPointerMove={(e) => e.pointerType === 'mouse' && setHover(locate(e.clientX, e.clientY))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const hit = locate(e.clientX, e.clientY);
          if (hit) set(SKILLS[hit.i].key, hit.level);
        }}
      >
        {/* сітка: 10 кілець, кожне друге темніше */}
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => (
          <polygon
            key={v}
            className={v % 2 ? 'ri-ring ri-ring--minor' : 'ri-ring'}
            points={SKILLS.map((_, i) => pt(i, v).join(',')).join(' ')}
          />
        ))}
        {SKILLS.map((s, i) => {
          const [ex, ey] = pt(i, 10);
          return <line key={s.key} className={`ri-axis${hover?.i === i || focused === i ? ' ri-axis--active' : ''}`} x1={C} y1={C} x2={ex} y2={ey} />;
        })}
        {[2, 4, 6, 8, 10].map((v) => (
          <text key={v} className="ri-tick" x={C + 9} y={pt(0, v)[1] + 3}>
            {v}
          </text>
        ))}

        {/* поточна оцінка */}
        {allSet && <polygon className="ri-shape" points={filled.map((p) => p!.join(',')).join(' ')} />}
        {!allSet &&
          filled.map((p, i) => {
            const q = filled[(i + 1) % N];
            return p && q ? <line key={i} className="ri-edge" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} /> : null;
          })}
        {filled.map((p, i) => (p ? <circle key={i} className="ri-dot" cx={p[0]} cy={p[1]} r={6} /> : null))}

        {/* підказка під курсором */}
        {hover && (
          <g className="ri-ghost" pointerEvents="none">
            <circle cx={pt(hover.i, hover.level)[0]} cy={pt(hover.i, hover.level)[1]} r={8} />
            <text x={pt(hover.i, hover.level)[0]} y={pt(hover.i, hover.level)[1] - 12} textAnchor="middle">
              {hover.level}
            </text>
          </g>
        )}

        {/* підписи навичок з поточним значенням; кожна — слайдер для клавіатури */}
        {SKILLS.map(({ key, label }, i) => {
          const [lx, ly] = pt(i, 12.6);
          const v = value[key];
          const anchor = Math.abs(lx - C) < 4 ? 'middle' : lx > C ? 'start' : 'end';
          return (
            <g
              key={key}
              tabIndex={0}
              role="slider"
              aria-label={label}
              aria-valuemin={1}
              aria-valuemax={10}
              aria-valuenow={v ?? undefined}
              aria-valuetext={v == null ? 'не оцінено' : String(v)}
              className={`ri-label${v == null ? ' ri-label--unset' : ''}`}
              onFocus={() => setFocused(i)}
              onBlur={() => setFocused(null)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                const cur = v ?? 0;
                const next =
                  e.key === 'ArrowUp' || e.key === 'ArrowRight' ? Math.min(10, cur + 1)
                  : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? Math.max(1, cur - 1)
                  : e.key === 'Home' ? 1
                  : e.key === 'End' ? 10
                  : /^[1-9]$/.test(e.key) ? Number(e.key)
                  : e.key === '0' ? 10
                  : e.key === 'Delete' || e.key === 'Backspace' ? null
                  : undefined;
                if (next === undefined) return;
                e.preventDefault();
                set(key, next);
              }}
            >
              <text x={lx} y={ly - 2} textAnchor={anchor}>
                {label}
              </text>
              <text x={lx} y={ly + 14} textAnchor={anchor} className="ri-value">
                {v ?? '—'}
              </text>
            </g>
          );
        })}
      </svg>
      {Object.values(value).some((v) => v != null) && (
        <button
          type="button"
          className="btn btn--sm btn--ghost radar-input__reset"
          onClick={() => onChange({ attack: null, defense: null, technique: null, tactics: null, speed: null, mental: null })}
        >
          Скинути
        </button>
      )}
    </div>
  );
}
