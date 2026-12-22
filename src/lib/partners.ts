// Розбір пари (ідея 5): підсумок із шаблонних фраз за ситуаціями — стиль пари, розстановка по квадратах,
// де гравці доповнюють одне одного й над чим працювати разом. Пороги, групи навичок і всі фрази — нижче в цьому файлі.
//
// Ім'я партнера підставляється лише в називному відмінку, а дієслова — в теперішньому часі, щоб не залежати від роду.
import { SKILLS, type SkillKey, type Skills } from './skills';

/** Пороги (шкала навичок 1–10). */
export const PAIR_RULES = {
  /** різниця між гравцями, з якої один «помітно сильніший» */
  GAP: 2,
  /** середнє пари, з якого навичка — спільний козир */
  STRONG: 7,
  /** середнє пари, до якого навичка — спільна зона росту */
  WEAK: 4.5,
  /** перевага атаки над захистом пари (чи навпаки), з якої стиль — атакувальний / захисний (з 1 майже не спрацьовувало, PARTNERS-04) */
  STYLE: 0.6,
  /** різниця «нахилів» гравців, з якої радимо, кому в якому квадраті */
  SIDE: 0.75,
};

/** Другий (лівий) квадрат — завершення: атака, швидкість. */
const SECOND: SkillKey[] = ['attack', 'speed'];
/** Перший (правий) квадрат — побудова й надійність: захист, психологія, тактика. Техніка потрібна обом — не враховуємо. */
const FIRST: SkillKey[] = ['defense', 'mental', 'tactics'];
/** Атака й захист пари — для стилю. */
const ATTACK_SIDE: SkillKey[] = ['attack', 'speed'];
const DEFENSE_SIDE: SkillKey[] = ['defense', 'tactics'];

/** Стиль пари за середніми навичками. */
const STYLE_TEXT = {
  attack: 'Ваша пара сильна в нападі й вирізнятиметься на корті — вам підійде агресивний стиль: займайте сітку першими, тисніть ударами з льоту й смешем.',
  defense: 'Ваша пара надійна в захисті — вам підійде терплячий стиль: тримайте задню лінію, грайте через скло й свічки та чекайте помилки суперника.',
  balancedStrong: 'Ваша пара сильна і в атаці, і в захисті — можете змінювати темп за ходом гри й підлаштовуватися під суперника.',
  balancedWeak: "Атака й захист у пари поки на одному, невисокому рівні — грайте простіше: менше ризику, більше м'ячів у корт.",
  balanced: "Атака й захист у пари врівноважені — тримайте контроль розіграшу й атакуйте, коли суперник дає короткий м'яч.",
};

/** Спільний козир (середнє пари ≥ STRONG, різниця < GAP). */
const STRONG_TEXT: Record<SkillKey, string> = {
  attack: 'Спільний козир — атака: обоє впевнено завершуєте біля сітки.',
  defense: 'Спільний козир — захист: суперникам буде важко пробити вашу пару.',
  technique: 'Спільний козир — техніка: можете грати складніші удари без зайвого ризику.',
  tactics: 'Спільний козир — тактика: ви однаково читаєте гру, тож легко домовитеся про план.',
  speed: 'Спільний козир — швидкість: удвох закриваєте весь корт і дотягуєтеся до укорочених.',
  mental: "Спільний козир — психологія: на тай-брейках і «золотих» м'ячах ваша пара не посиплеться.",
};

/**
 * Розстановка. {L} / {R} — «перевага в …» в навичках свого квадрата, де гравець сильніший за партнера
 * (до двох), або запасна фраза, якщо таких немає.
 */
const SIDE_TEXT = {
  meSecond: 'Вам — другий квадрат (лівий): {L} — для смешів і завершальних ударів. {name} — перший (правий): {R} — це надійна побудова розіграшу.',
  partnerSecond: '{name} — другий квадрат (лівий): {L} — для смешів і завершальних ударів. Вам — перший (правий): {R} — це надійна побудова розіграшу.',
  similar: "Стиль у вас схожий — спробуйте обидві розстановки; у другий квадрат (лівий) зазвичай стає той, хто впевненіше б'є смеш.",
  secondFallback: 'атакувальніший стиль',
  firstFallback: 'стабільніша гра',
};

/** Навички в місцевому відмінку — для «перевага в …». */
const LOC: Record<SkillKey, string> = {
  attack: 'атаці',
  defense: 'захисті',
  technique: 'техніці',
  tactics: 'тактиці',
  speed: 'швидкості',
  mental: 'психології',
};

/** Різниця ≥ GAP: окремо «сильніші ви» і «сильніший партнер». */
const TIP_TEXT: Record<SkillKey, { me: string; partner: string }> = {
  attack: {
    me: "Атака сильніша у вас — беріть на себе завершення, а від партнера чекайте підготовчих м'ячів.",
    partner: '{name} сильніше атакує — грайте на підготовку й віддавайте завершення розіграшу.',
  },
  defense: {
    me: 'У захисті надійніші ви — у важких розіграшах страхуйте задню лінію.',
    partner: '{name} надійніше захищається — можете сміливіше йти до сітки: тил прикритий.',
  },
  technique: {
    me: 'Техніка сильніша у вас — можете підтягнути партнера: підкажіть постановку ударів на спільному тренуванні.',
    partner: '{name} має кращу техніку — попросіть порад щодо ударів: у такого партнера можна багато чого навчитися.',
  },
  tactics: {
    me: 'Тактично сильніші ви — беріть на себе план на гру й підказки між розіграшами.',
    partner: '{name} краще читає гру — обговорюйте план перед матчем і довіряйте підказкам.',
  },
  speed: {
    me: 'Ви швидші — закривайте центр і укорочені, страхуйте партнера на виходах до сітки.',
    partner: "{name} швидше рухається — віддавайте м'ячі по центру й не бійтеся укорочених.",
  },
  mental: {
    me: 'Психологічно стійкіші ви — підтримуйте партнера після помилок і тримайте спокій пари на важких рахунках.',
    partner: '{name} стійкіше тримає тиск — на важких рахунках спирайтеся на цей спокій, а після помилок не закривайтеся.',
  },
};

/**
 * Спільна зона росту: до двох навичок із середнім пари ≤ WEAK. Якщо таких немає — найслабша з тих, де гравці приблизно рівні
 * (різниця < GAP) і яка не є спільним козирем; немає й такої — блок не показуємо.
 */
const WEAK_TEXT: Record<SkillKey, string> = {
  attack: 'Атака: тренуйте разом смеш і удари з льоту біля сітки.',
  defense: 'Захист: відпрацьовуйте гру від скла й свічки.',
  technique: 'Техніка: кілька занять із тренером удвох дадуть швидкий результат.',
  tactics: 'Тактика: перед матчем домовляйтеся, куди граєте й хто бере центр.',
  speed: 'Швидкість: додайте роботу ніг і вихід до сітки після подачі.',
  mental: 'Психологія: домовтеся про підтримку після помилок і короткі паузи між розіграшами.',
};

/** Навички в називному відмінку з малої — для «Сильні сторони пари». */
const NOM: Record<SkillKey, string> = {
  attack: 'атака',
  defense: 'захист',
  technique: 'техніка',
  tactics: 'тактика',
  speed: 'швидкість',
  mental: 'психологія',
};

export interface PairSummary {
  /** середнє пари за кожною навичкою — для радара */
  pair: Skills;
  /** сильні сторони пари: дві найвищі навички за середнім пари (обіцяно в описі Pro, PARTNERS-04) */
  strengths: string;
  /** стиль пари + спільний козир */
  style: string[];
  /** розстановка по квадратах */
  side: string;
  /** де доповнюєте одне одного (до 3 речень; навички, вже названі в розстановці, не повторюємо) */
  tips: string[];
  /** над чим працювати разом (0–2 речення) */
  weak: string[];
}

const avg = (s: Skills, keys: SkillKey[]) => keys.reduce((t, k) => t + (s[k] ?? 0), 0) / keys.length;
const fill = (t: string, name: string) => t.split('{name}').join(name);

/** Навички з набору, де a сильніший за b (від найбільшої різниці), не більше двох. */
function edges(a: Skills, b: Skills, keys: SkillKey[]): SkillKey[] {
  return keys
    .filter((k) => a[k]! > b[k]!)
    .sort((x, y) => a[y]! - b[y]! - (a[x]! - b[x]!))
    .slice(0, 2);
}

/** Підсумок пари; null — якщо в когось заповнені не всі шість навичок. */
export function summarisePair(me: Skills, partner: Skills, name: string): PairSummary | null {
  if (SKILLS.some(({ key }) => me[key] == null || partner[key] == null)) return null;
  const R = PAIR_RULES;
  const keys = SKILLS.map((s) => s.key);
  const pair = Object.fromEntries(keys.map((k) => [k, Math.round(((me[k]! + partner[k]!) / 2) * 10) / 10])) as Skills;
  const p = (k: SkillKey) => pair[k]!;
  const gap = (k: SkillKey) => me[k]! - partner[k]!;

  // 1. Стиль пари + спільний козир
  const att = avg(pair, ATTACK_SIDE);
  const def = avg(pair, DEFENSE_SIDE);
  const style = [
    att - def >= R.STYLE
      ? STYLE_TEXT.attack
      : def - att >= R.STYLE
        ? STYLE_TEXT.defense
        : att >= R.STRONG && def >= R.STRONG
          ? STYLE_TEXT.balancedStrong
          : att <= R.WEAK && def <= R.WEAK
            ? STYLE_TEXT.balancedWeak
            : STYLE_TEXT.balanced,
  ];
  const strong = keys.filter((k) => p(k) >= R.STRONG && Math.abs(gap(k)) < R.GAP).sort((x, y) => p(y) - p(x))[0];
  if (strong) style.push(STRONG_TEXT[strong]);

  // 2. Розстановка: у другий квадрат — той, хто сильніший в атаці й швидкості (PARTNERS-02: раніше — за «нахилом»,
  // і сильніший в атаці міг опинитися в першому квадраті, а поради нижче казали йому завершувати). Якщо в атаці
  // рівні — за нахилом до атаки відносно захисту/психології/тактики.
  const lean = (s: Skills) => avg(s, SECOND) - avg(s, FIRST);
  const strength = avg(me, SECOND) - avg(partner, SECOND);
  const d = Math.abs(strength) >= R.SIDE ? strength : lean(me) - lean(partner);
  let side = SIDE_TEXT.similar;
  let named: SkillKey[] = [];
  let meSecond: boolean | null = null;
  if (Math.abs(d) >= R.SIDE) {
    meSecond = d > 0;
    const [l, r] = meSecond ? [me, partner] : [partner, me];
    const lEdge = edges(l, r, SECOND);
    const rEdge = edges(r, l, FIRST);
    named = [...lEdge, ...rEdge];
    const adv = (ks: SkillKey[], mine: boolean, fallback: string) =>
      ks.length ? `${mine ? 'ваша перевага' : 'перевага'} в ${ks.map((k) => LOC[k]).join(' та ')}` : fallback;
    const L = adv(lEdge, meSecond, SIDE_TEXT.secondFallback);
    const Rt = adv(rEdge, !meSecond, SIDE_TEXT.firstFallback);
    side = fill(meSecond ? SIDE_TEXT.meSecond : SIDE_TEXT.partnerSecond, name).replace('{L}', L).replace('{R}', Rt);
  }

  // 3. Доповнюєте одне одного — без порад, що сперечаються з розстановкою: навичку другого квадрата «сильніша»
  // має той, хто в другому, а першого — той, хто в першому
  const against = (k: SkillKey) =>
    meSecond != null && ((SECOND.includes(k) && gap(k) > 0 !== meSecond) || (FIRST.includes(k) && gap(k) > 0 === meSecond));
  const tips = keys
    .filter((k) => Math.abs(gap(k)) >= R.GAP && !named.includes(k) && !against(k))
    .sort((x, y) => Math.abs(gap(y)) - Math.abs(gap(x)))
    .slice(0, 3)
    .map((k) => fill(TIP_TEXT[k][gap(k) > 0 ? 'me' : 'partner'], name));

  // 4. Над чим працювати разом — лише спільні слабкі місця: якщо в одного з гравців помітна перевага, це вже
  // «доповнюєте одне одного», а не спільна зона росту (PARTNERS-03)
  const low = keys.filter((k) => p(k) <= R.WEAK && Math.abs(gap(k)) < R.GAP).sort((x, y) => p(x) - p(y));
  const even = keys.filter((k) => Math.abs(gap(k)) < R.GAP && p(k) < R.STRONG).sort((x, y) => p(x) - p(y));
  const weak = (low.length ? low.slice(0, 2) : even.slice(0, 1)).map((k) => WEAK_TEXT[k]);

  // 5. Сильні сторони пари — дві найвищі навички за середнім
  const top = [...keys].sort((x, y) => p(y) - p(x)).slice(0, 2);
  const num = (k: SkillKey) => p(k).toLocaleString('uk-UA', { maximumFractionDigits: 1 });
  const strengths = `${NOM[top[0]][0].toUpperCase()}${NOM[top[0]].slice(1)} (${num(top[0])}) і ${NOM[top[1]]} (${num(top[1])}) — будуйте гру пари навколо них.`;

  return { pair, strengths, style, side, tips, weak };
}
