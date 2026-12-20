// Розбір пари (ідея 5): що в пари вже сильне, над чим працювати разом і де гравці доповнюють одне одного.
import { SKILLS, type SkillKey, type Skills } from './skills';

export interface PairSkill {
  key: SkillKey;
  label: string;
  me: number;
  partner: number;
  /** середнє пари */
  pair: number;
}

export interface PairAnalysis {
  /** середнє пари за кожною навичкою — для радара */
  pair: Skills;
  /** 2 найсильніші навички пари */
  strong: PairSkill[];
  /** 2 найслабші навички пари */
  weak: PairSkill[];
  /** де різниця ≥ 2 (до 3 найбільших): один закриває слабке місце іншого */
  complement: PairSkill[];
}

/** Різниця, з якої вважаємо, що один гравець помітно сильніший за іншого. */
const COMPLEMENT_GAP = 2;

export function analysePair(me: Skills, partner: Skills): PairAnalysis | null {
  const rows: PairSkill[] = [];
  for (const { key, label } of SKILLS) {
    const a = me[key];
    const b = partner[key];
    if (a == null || b == null) continue;
    rows.push({ key, label, me: a, partner: b, pair: Math.round(((a + b) / 2) * 10) / 10 });
  }
  if (rows.length < SKILLS.length) return null;
  const pair = Object.fromEntries(rows.map((r) => [r.key, r.pair])) as Skills;
  const byPair = [...rows].sort((x, y) => y.pair - x.pair);
  return {
    pair,
    strong: byPair.slice(0, 2),
    weak: byPair.slice(-2).reverse(),
    complement: rows
      .filter((r) => Math.abs(r.me - r.partner) >= COMPLEMENT_GAP)
      .sort((x, y) => Math.abs(y.me - y.partner) - Math.abs(x.me - x.partner))
      .slice(0, 3),
  };
}

/**
 * Порада для навички, де гравці помітно різняться: окремо «сильніші ви» і «сильніший партнер».
 * Ім'я партнера — лише в називному відмінку, а дієслова — в теперішньому часі, щоб не залежати від роду.
 */
const TIPS: Record<SkillKey, { me: string; partner: string }> = {
  attack: {
    me: 'Атака — за вами: беріть на себе завершальні удари біля сітки, а {name} готує вам момент.',
    partner: '{name} сильніше атакує: будуйте розіграш так, щоб завершувати біля сітки міг саме {name}.',
  },
  defense: {
    me: 'У захисті надійніші ви: у важких розіграшах тримайте задню лінію й скло, поки {name} тисне біля сітки.',
    partner: '{name} надійніше захищається — тож у важких розіграшах ви можете сміливіше йти до сітки.',
  },
  technique: {
    me: 'Техніка — ваша сильна сторона: поділіться порадами щодо ударів — на спільному тренуванні це швидко дасть результат.',
    partner: '{name} технічніший — попросіть порад щодо ударів: це найшвидший спосіб підтягнути власну техніку.',
  },
  tactics: {
    me: 'Тактично ви сильніші: беріть на себе план на гру — куди грати й коли міняти темп.',
    partner: '{name} краще читає гру: обговорюйте план перед матчем і прислухайтеся до підказок під час розіграшу.',
  },
  speed: {
    me: 'Ви швидші: беріть на себе м\'ячі по центру й укорочені — так пара закриє більше корту.',
    partner: '{name} швидше рухається: м\'ячі по центру й укорочені можна віддавати — так пара закриє більше корту.',
  },
  mental: {
    me: 'Ви стійкіші психологічно: на важких рахунках тримайте настрій пари — підбадьорюйте й не давайте поспішати.',
    partner: '{name} спокійніше тримає тиск: на важких рахунках спирайтеся на цей спокій і не поспішайте.',
  },
};

export function complementTip(s: PairSkill, name: string): string {
  return TIPS[s.key][s.me > s.partner ? 'me' : 'partner'].split('{name}').join(name);
}
