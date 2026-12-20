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
  /** де різниця ≥ 2: один закриває слабке місце іншого */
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
    complement: rows.filter((r) => Math.abs(r.me - r.partner) >= COMPLEMENT_GAP).sort((x, y) => Math.abs(y.me - y.partner) - Math.abs(x.me - x.partner)),
  };
}
