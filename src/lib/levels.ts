// Шкала турнирних категорій. Індекс (1..9) зберігається в базі, літера показується в інтерфейсі.

export interface Level {
  value: number;
  code: string;
  title: string;
  /** Орієнтир за популярною шкалою 0–7 (Playtomic та подібні). Лише для загального розуміння. */
  approx: string;
  description: string;
}

export const LEVELS: Level[] = [
  {
    value: 1,
    code: 'D',
    title: 'Початківець',
    approx: '≈ 1.0–2.0',
    description: "Знає правила й рахунок, тримає м'яч у розіграші на невисокій швидкості. Гра від скла і біля сітки лише освоюється.",
  },
  {
    value: 2,
    code: 'D+',
    title: 'Впевнений початківець',
    approx: '≈ 2.0–2.5',
    description: "Стабільна подача та базові удари з відскоку. Починає відігравати м'ячі після заднього скла, розуміє, коли виходити до сітки.",
  },
  {
    value: 3,
    code: 'C-',
    title: 'Аматор',
    approx: '≈ 2.5–3.0',
    description: "Впевнено грає з льоту, з'являються бандеха і свічка. Тримає середній темп, але помиляється під тиском і після бокового скла.",
  },
  {
    value: 4,
    code: 'C',
    title: 'Середній аматор',
    approx: '≈ 3.0–3.5',
    description: 'Стабільно грає від скла, контролює бандеху і свічку, розуміє тактику пари. Регулярно грає турніри свого рівня.',
  },
  {
    value: 5,
    code: 'C+',
    title: 'Сильний аматор',
    approx: '≈ 3.5–4.0',
    description: 'Спрямовує бандеху і вібору, атакує біля сітки, змінює темп. Помилок мало навіть у довгих розіграшах.',
  },
  {
    value: 6,
    code: 'B-',
    title: 'Просунутий',
    approx: '≈ 4.0–4.5',
    description: 'Будує розіграш тактично, періодично добиває смешем за межі корту. Стабільно перемагає на турнірах категорії C.',
  },
  {
    value: 7,
    code: 'B',
    title: 'Сильний просунутий',
    approx: '≈ 4.5–5.0',
    description: 'Високий темп, усі удари стабільні, впевнений смеш «на виліт». Призер турнірів категорії B.',
  },
  {
    value: 8,
    code: 'B+',
    title: 'Напівпрофесіонал',
    approx: '≈ 5.0–5.5',
    description: 'Регулярні тренування й турніри федерації, верх міських і національних рейтингів.',
  },
  {
    value: 9,
    code: 'A',
    title: 'Професіонал',
    approx: '≈ 5.5+',
    description: 'Топ національного рейтингу, міжнародні турніри.',
  },
];

export const MIN_LEVEL = LEVELS[0].value;
export const MAX_LEVEL = LEVELS[LEVELS.length - 1].value;

export function levelByValue(value: number | null | undefined): Level | null {
  if (value == null || Number.isNaN(value)) return null;
  const rounded = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(value)));
  return LEVELS.find((l) => l.value === rounded) ?? null;
}

/** Колір бейджа: від зеленого (початківець) до червоного (профі). */
export function levelColor(value: number | null | undefined): string {
  if (value == null) return 'var(--muted)';
  const t = (Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, value)) - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL);
  const hue = 130 - t * 130;
  return `hsl(${hue.toFixed(0)} 65% 42%)`;
}

/** Букви категорій від слабшої до сильнішої (D+ входить у D, C−/C+ — у C тощо). */
export const LETTERS = ['D', 'C', 'B', 'A'] as const;
export type Letter = (typeof LETTERS)[number];

/** Буква категорії за рівнем 1–9, як у базі (level_group): 1–2 → D, 3–5 → C, 6–8 → B, 9 → A. */
export function letterOf(value: number | null | undefined): Letter | null {
  const l = levelByValue(value);
  if (!l) return null;
  return l.value <= 2 ? 'D' : l.value <= 5 ? 'C' : l.value <= 8 ? 'B' : 'A';
}
