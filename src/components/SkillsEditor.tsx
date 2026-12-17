import { SKILLS, type Skills } from '../lib/skills';

/** Шесть ползунков 1–10. Пока ползунок не трогали, значение «—» (не оценено). */
export function SkillsEditor({ value, onChange }: { value: Skills; onChange: (v: Skills) => void }) {
  return (
    <div className="skills-editor">
      {SKILLS.map(({ key, label }) => (
        <label key={key} className={value[key] == null ? 'unset' : ''}>
          <span>{label}</span>
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={value[key] ?? 5}
            onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
          />
          <b>{value[key] ?? '—'}</b>
          {value[key] != null && (
            <button type="button" className="icon-btn small" title="Прибрати" onClick={() => onChange({ ...value, [key]: null })}>
              ×
            </button>
          )}
        </label>
      ))}
    </div>
  );
}
