// Навыки игрока для лепестковой диаграммы: 6 параметров по шкале 1–10.
export const SKILLS = [
  { key: 'attack', label: 'Атака' },
  { key: 'defense', label: 'Захист' },
  { key: 'technique', label: 'Техніка' },
  { key: 'tactics', label: 'Тактика' },
  { key: 'speed', label: 'Швидкість' },
  { key: 'mental', label: 'Психологія' },
] as const;

export type SkillKey = (typeof SKILLS)[number]['key'];
export type Skills = Record<SkillKey, number | null>;

export const emptySkills = (): Skills => ({ attack: null, defense: null, technique: null, tactics: null, speed: null, mental: null });
export const hasAnySkill = (s: Skills | null | undefined) => !!s && SKILLS.some(({ key }) => s[key] != null);
/** Сколько из шести навыков ещё не оценено. */
export const missingSkills = (s: Skills) => Object.values(s).filter((v) => v == null).length;

export const skillArgs = (s: Skills) => ({ a: s.attack, d: s.defense, te: s.technique, ta: s.tactics, s: s.speed, m: s.mental });
