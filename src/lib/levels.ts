// Шкала турнирных категорий. Индекс (1..9) хранится в базе, буква показывается в интерфейсе.
// Чтобы поменять шкалу, достаточно отредактировать этот массив (и CHECK в SQL, если меняется длина).

export interface Level {
  value: number;
  code: string;
  title: string;
  /** Ориентир по популярной шкале 0–7 (Playtomic и аналоги). Только для общего понимания. */
  approx: string;
  description: string;
}

export const LEVELS: Level[] = [
  {
    value: 1,
    code: 'D',
    title: 'Начинающий',
    approx: '≈ 1.0–2.0',
    description:
      'Знает правила и счёт, держит мяч в розыгрыше на невысокой скорости. Игра от стекла и у сетки только осваивается.',
  },
  {
    value: 2,
    code: 'D+',
    title: 'Уверенный начинающий',
    approx: '≈ 2.0–2.5',
    description:
      'Стабильная подача и базовые удары с отскока. Начинает отыгрывать мячи после заднего стекла, понимает, когда выходить к сетке.',
  },
  {
    value: 3,
    code: 'C-',
    title: 'Любитель',
    approx: '≈ 2.5–3.0',
    description:
      'Уверенно играет с лёта, появляются бандеха и свеча. Держит средний темп, но ошибается под давлением и после боковых стёкол.',
  },
  {
    value: 4,
    code: 'C',
    title: 'Средний любитель',
    approx: '≈ 3.0–3.5',
    description:
      'Стабильно играет от стёкол, контролирует бандеху и свечу, понимает тактику пары. Регулярно играет турниры своего уровня.',
  },
  {
    value: 5,
    code: 'C+',
    title: 'Сильный любитель',
    approx: '≈ 3.5–4.0',
    description:
      'Направляет бандеху и вибору, атакует у сетки, меняет темп. Ошибок мало даже в длинных розыгрышах.',
  },
  {
    value: 6,
    code: 'B-',
    title: 'Продвинутый',
    approx: '≈ 4.0–4.5',
    description:
      'Строит розыгрыш тактически, периодически добивает смэшем за пределы корта. Стабильно побеждает на турнирах категории C.',
  },
  {
    value: 7,
    code: 'B',
    title: 'Сильный продвинутый',
    approx: '≈ 4.5–5.0',
    description:
      'Высокий темп, все удары стабильны, уверенный смэш «на вылет». Призёр турниров категории B.',
  },
  {
    value: 8,
    code: 'B+',
    title: 'Полупрофессионал',
    approx: '≈ 5.0–5.5',
    description: 'Регулярные тренировки и турниры федерации, верх городских и национальных рейтингов.',
  },
  {
    value: 9,
    code: 'A',
    title: 'Профессионал',
    approx: '≈ 5.5+',
    description: 'Топ национального рейтинга, международные турниры.',
  },
];

export const MIN_LEVEL = LEVELS[0].value;
export const MAX_LEVEL = LEVELS[LEVELS.length - 1].value;

export function levelByValue(value: number | null | undefined): Level | null {
  if (value == null || Number.isNaN(value)) return null;
  const rounded = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(value)));
  return LEVELS.find((l) => l.value === rounded) ?? null;
}

/** Цвет бейджа: от зелёного (новичок) к красному (профи). */
export function levelColor(value: number | null | undefined): string {
  if (value == null) return 'var(--muted)';
  const t = (Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, value)) - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL);
  const hue = 130 - t * 130; // 130 = зелёный, 0 = красный
  return `hsl(${hue.toFixed(0)} 65% 42%)`;
}
