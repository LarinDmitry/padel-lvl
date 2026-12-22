// Бот @padel_lvl_bot.
// • Особисті: /start і /stop — сповіщення (ідея 4); блокування/розблокування бота.
// • «Попросити оцінку» (ідея 6): запрошення власнику в особисті й вбудований режим (@padel_lvl_bot у будь-якому чаті).
// • Чати (#10): /lvl Прізвище — рівень гравця; /check C + список пар — перевірка заявок (лише Pro і суперадмін);
//   ті самі команди — в особистих. У вбудованому режимі «@padel_lvl_bot Прізвище» — знайти гравця й надіслати в чат.
//   У чат іде лише те, що бачить гість на сайті: рівень системи, кількість оцінок, самооцінка, область, тренер.
//   Ліміти (bot_allowed): суперадмін — без обмежень; Pro й адміни — 30 команд на добу; решта — 20 на годину в чаті.
// • Переоцінка (#11): кнопки «Без змін» / «Давно не грали» під нагадуванням (callback_query).
// • Прогноз матчу (#13): /match у групі (лише суперадмін) — пост із кнопками «Перемога пари А/Б» (callback mv:…).
//   Таймер, рендер і відео-постер — функція match-tick і workflow poster.yml.
// Verify JWT — вимкнено: Telegram надсилає оновлення без JWT. Справжність перевіряємо секретом вебхука
// (заголовок X-Telegram-Bot-Api-Secret-Token); секрет виводиться з TELEGRAM_BOT_TOKEN, окремо зберігати нічого не треба.
// Підключення вебхука: суперадмін на сайті («Суперадмін» → «Бот Telegram») — POST {setup: true} зі своїм JWT.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const SITE = (Deno.env.get('SITE_URL') ?? 'https://larindmitry.github.io/padel-lvl/').replace(/\/?$/, '/');
const SELF_URL = `${Deno.env.get('SUPABASE_URL')}/functions/v1/bot-webhook`;
const BOT_USERNAME = (Deno.env.get('BOT_USERNAME') ?? 'padel_lvl_bot').toLowerCase();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function webhookSecret(token: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('padel-lvl-webhook:' + token)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const TEXT = {
  on: '✅ Сповіщення увімкнено. Напишу, коли вас оцінять, коли зміниться категорія й коли вистачить оцінок для картки гравця, а раз на тиждень нагадаю переоцінити гравців, яких ви оцінювали давно. Не частіше разу на годину й не вночі.\n\n/stop — вимкнути. Окремі події налаштовуються у вашому профілі на сайті.',
  off: '🔕 Сповіщення вимкнено.\n\n/start — увімкнути знову.',
  none: `👋 Це бот Padel LVL — бази рівнів гравців у падел.\n\nУвійдіть на сайті через Telegram і створіть свій профіль — тоді я повідомлятиму, коли вас оцінять:\n${SITE}`,
  // BOT-04: що можна просто написати прізвище, вбудований режим у будь-якому чаті й посилання на сайт
  help:
    '👋 Я бот Padel LVL — відкритої бази рівнів гравців у падел.\n\n' +
    'Просто напишіть прізвище або @нік — покажу рівень гравця.\n' +
    'У будь-якому чаті: @padel_lvl_bot Прізвище — і виберіть гравця зі списку.\n\n' +
    '/lvl Прізвище — рівень гравця (або @нік)\n' +
    '/check C і далі список пар — перевірка заявок на турнір (Pro)\n' +
    '/start — увімкнути сповіщення\n/stop — вимкнути сповіщення\n/help — ця довідка\n\n' +
    `Сайт: ${SITE}`,
  group:
    '👋 Привіт! Я бот Padel LVL — відкритої бази рівнів гравців у падел.\n\n' +
    '/lvl Прізвище — рівень гравця (або @нік)\n' +
    '/check C і з нового рядка список пар — перевірка заявок на турнір (для Pro)\n\n' +
    `Сайт: ${SITE}`,
  lvlUsage: 'Напишіть прізвище або @нік після команди, наприклад:\n/lvl Гущак',
  checkUsage:
    'Вкажіть категорію турніру, а з нового рядка — список пар (один рядок — пара, гравці через «/», «+» або «&»). Наприклад:\n\n' +
    '/check C\nГущак / Петренко\n@nick + Іваненко',
  checkPro: '🔒 Перевірка заявок — функція Pro. Її можуть запускати лише користувачі Pro.',
  // те, що отримає знайомий
  invite: 'Привіт! Оціни, будь ласка, мій рівень у паделі — це займе хвилину 🎾',
  // власнику в особисті, над карткою / текстом запрошення
  ready: (card: boolean) =>
    `Ваше запрошення оцінити рівень готове 👇\n\nНатисніть «Надіслати знайомому» й виберіть чат — туди піде ${card ? 'ваша картка гравця' : 'запрошення'} з кнопкою «Оцінити». Можна надіслати кільком людям.`,
};
const rateUrl = (playerId: string) => `${SITE}?from=tg#/player/${playerId}/rate`;
const profileUrl = (playerId: string) => `${SITE}?from=tg#/player/${playerId}`;
const rateKeyboard = (playerId: string) => ({ inline_keyboard: [[{ text: '⭐ Оцінити', url: rateUrl(playerId) }]] });
const profileKeyboard = (playerId: string) => ({ inline_keyboard: [[{ text: 'Профіль', url: profileUrl(playerId) }]] });

// ================= Гравці: пошук і текст =================
const LEVEL_CODES = ['D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A'];
const MIN_CONFIDENT = 3;
const levelIdx = (v: number) => Math.min(9, Math.max(1, Math.round(v)));
const levelCode = (v: number) => LEVEL_CODES[levelIdx(v) - 1];

interface BotPlayer {
  id: string;
  full_name: string;
  telegram: string;
  city: string | null;
  self_level: number | null;
  n_votes: number;
  level: number | null;
  clubs: string | null;
}

/** Рівень, яким судимо (як на сторінці перевірки): система з ≥3 оцінок, інакше самооцінка, інакше що є. */
function effective(p: BotPlayer): { level: number | null; bySelf: boolean } {
  if (p.level != null && p.n_votes >= MIN_CONFIDENT) return { level: Number(p.level), bySelf: false };
  if (p.self_level != null) return { level: p.self_level, bySelf: true };
  return { level: p.level == null ? null : Number(p.level), bySelf: false };
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}
const votesText = (n: number) => plural(n, 'оцінка', 'оцінки', 'оцінок');
const regionShort = (r: string | null) => (r ? r.replace(/ область$/, ' обл.') : '');

/** Коротко в один рядок: «C+ · 5 оцінок» / «C · самооцінка» */
function levelLine(p: BotPlayer): string {
  if (p.level != null && p.n_votes >= MIN_CONFIDENT) return `<b>${levelCode(Number(p.level))}</b> · ${votesText(p.n_votes)}`;
  if (p.self_level != null) return `<b>${levelCode(p.self_level)}</b> · самооцінка${p.n_votes ? `, ${votesText(p.n_votes)} від інших` : ''}`;
  if (p.level != null) return `<b>${levelCode(Number(p.level))}</b> · лише ${votesText(p.n_votes)}`;
  return 'оцінок ще немає';
}

function playerText(p: BotPlayer): string {
  const lines = [`<b>${esc(p.full_name)}</b>${p.city ? ` · ${esc(regionShort(p.city))}` : ''}`];
  if (p.level != null && p.n_votes >= MIN_CONFIDENT) {
    lines.push(`Рівень: <b>${levelCode(Number(p.level))}</b> — ${votesText(p.n_votes)}`);
  } else if (p.self_level != null) {
    lines.push(`Самооцінка: <b>${levelCode(p.self_level)}</b> <i>(${p.n_votes ? `від інших поки лише ${votesText(p.n_votes)}` : 'оцінок від інших ще немає'})</i>`);
  } else if (p.level != null) {
    lines.push(`Рівень: <b>${levelCode(Number(p.level))}</b> <i>(лише ${votesText(p.n_votes)} — рівень попередній)</i>`);
  } else {
    lines.push('Оцінок ще немає');
  }
  if (p.clubs) lines.push(`🎾 Тренер · ${esc(p.clubs)}`);
  return lines.join('\n');
}

// апострофи (' ’ ʼ ‘ `) прибираємо: «В'ячеслав», «В’ячеслав» і «Вячеслав» — те саме ім'я (як на сайті)
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’ʼ‘`]/g, '')
    .replace(/[^\p{L}\p{N}@_\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Той самий пошук, що на сторінці #/check: @нік / t.me — точно; інакше кожне слово запиту — початок слова в імені. */
function search(query: string, players: BotPlayer[]): BotPlayer[] {
  const q = query.trim();
  const nick = q.match(/(?:t\.me\/|@)([a-z0-9_]{3,})/i)?.[1]?.toLowerCase();
  if (nick) return players.filter((p) => p.telegram.toLowerCase() === nick);
  const tokens = norm(q);
  if (!tokens.length) return [];
  return players.filter((p) => {
    const words = norm(p.full_name);
    return tokens.every((t) => words.some((w) => w.startsWith(t)));
  });
}

// Список гравців тримаємо в пам'яті функції хвилину (BOT-02): серія команд підряд не тягне всю базу щоразу.
let playersCache: { at: number; list: BotPlayer[] } | null = null;
const PLAYERS_TTL_MS = 60_000;
async function loadPlayers(admin: SupabaseClient): Promise<BotPlayer[]> {
  if (playersCache && Date.now() - playersCache.at < PLAYERS_TTL_MS) return playersCache.list;
  const { data, error } = await admin.rpc('bot_players');
  if (error) throw error;
  const list = ((data ?? []) as BotPlayer[]).sort((a, b) => a.full_name.localeCompare(b.full_name, 'uk'));
  playersCache = { at: Date.now(), list };
  return list;
}

// ================= /check =================
type Verdict = 'ok' | 'above' | 'below' | 'unknown';
const ICON: Record<Verdict, string> = { ok: '✓', above: '▲', below: '▼', unknown: '?' };
function verdictOf(level: number | null, category: number): Verdict {
  if (level == null) return 'unknown';
  const r = Math.round(level);
  if (r > category) return 'above';
  if (r < category - 1) return 'below';
  return 'ok';
}

/** «C», «c+», «С-» (кирилиця), «C−» → індекс 1..9 */
function parseCategory(s: string): number | null {
  const t = s
    .trim()
    .toUpperCase()
    .replace(/С/g, 'C')
    .replace(/В/g, 'B')
    .replace(/А/g, 'A')
    .replace(/Д/g, 'D')
    .replace(/[−–—]/g, '-');
  const i = LEVEL_CODES.indexOf(t);
  return i < 0 ? null : i + 1;
}

function checkReport(category: number, lines: string[], players: BotPlayer[]): { text: string; found: number } {
  const rows = lines
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((line) =>
      line
        .replace(/(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//gi, '@')
        .split(/\s*[\/+&;]\s*|\s+[—–-]\s+/)
        .filter(Boolean)
        .slice(0, 6)
        .map((q) => {
          const c = search(q, players);
          const p = c.length === 1 ? c[0] : null;
          return { query: q, p, many: c.length > 1, ...(p ? effective(p) : { level: null, bySelf: false }) };
        }),
    );
  const all = rows.flat();
  const seen = new Map<string, number>();
  for (const m of all) if (m.p) seen.set(m.p.id, (seen.get(m.p.id) ?? 0) + 1);
  const count = (v: Verdict) => all.filter((m) => m.p && verdictOf(m.level, category) === v).length;
  const found = all.filter((m) => m.p).length;

  const out: string[] = [];
  const code = LEVEL_CODES[category - 1];
  out.push(`<b>Перевірка заявок · категорія ${code}</b>`);
  out.push(`Гравців: ${all.length} · ✓ ${count('ok')} · ▲ ${count('above')} · ▼ ${count('below')} · ? ${all.length - found}`);
  out.push('');
  rows.forEach((pair, i) => {
    const parts = pair.map((m) => {
      if (!m.p) return `? ${esc(m.query)} <i>(${m.many ? 'кілька збігів' : 'немає в базі'})</i>`;
      const v = verdictOf(m.level, category);
      const lvl = m.level == null ? '—' : levelCode(m.level) + (m.bySelf ? ' сам.' : '');
      const diff = v === 'above' && m.level != null ? ` +${Math.round(m.level) - category}` : '';
      const dup = (seen.get(m.p.id) ?? 0) > 1 ? ' ⚠️ заявлений кілька разів' : '';
      return `${ICON[v]} ${esc(m.p.full_name)} — ${lvl}${diff}${dup}`;
    });
    let line = `${i + 1}. ${parts.join(' / ')}`;
    const lv = pair.map((m) => m.level).filter((v): v is number => v != null);
    if (pair.length === 2 && lv.length === 2) {
      const avg = (lv[0] + lv[1]) / 2;
      const pv = verdictOf(avg, category);
      line += ` · пара ${levelCode(avg)} ${ICON[pv]}${pv === 'above' ? ' вище' : pv === 'below' ? ' нижче' : ''}`;
    }
    if (pair.length > 2) line += ` · ⚠️ у рядку ${pair.length} гравці — перевірте пару`;
    out.push(line);
  });
  out.push('');
  out.push(`<i>▲ — вище за ${code}; ▼ — на 2+ ступені нижче; «сам.» — самооцінка (оцінок від інших ще мало).</i>`);
  let text = out.join('\n');
  if (text.length > 4000) text = text.slice(0, 3990) + '\n…';
  return { text, found };
}

// ================= Переоцінка (#11) =================
/** Той самий текст і кнопки, що в notify-send. test — кнопки нічого не змінюють у базі (перевірка суперадміном). */
function buildRerate(players: { id: string; name: string; level: number | null }[], test = false) {
  const lines = [
    ...(test ? ['🧪 Тестове нагадування: кнопки нічого не змінюють.', ''] : []),
    '🔄 Ви оцінювали цих гравців понад 3 місяці тому. Чи змінився їхній рівень?',
    '',
  ];
  players.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.name} — ${p.level ? `ви ставили ${LEVEL_CODES[p.level - 1]}` : 'ви оцінювали навички'}`);
  });
  lines.push(
    '',
    '«Без змін» — оцінка лишається, нагадаю через 3 місяці. «Переоцінити» — відкриє профіль з оцінкою рівня й навичок. «Не граємо» — більше не нагадувати про гравця.',
    '',
    '/stop — вимкнути сповіщення',
  );
  const pre = test ? 't' : 'r';
  const buttons = players.map((p, i) => [
    { text: `${i + 1}: Без змін`, callback_data: `${pre}k:${p.id}` },
    { text: `${i + 1}: Переоцінити`, url: `${SITE}?from=tg#/player/${p.id}/rerate` },
    { text: `${i + 1}: Не граємо`, callback_data: `${pre}s:${p.id}` },
  ]);
  return { text: lines.join('\n'), buttons };
}

// ================= Прогноз матчу (#13) =================
// /match [тема] @a1 @a2 @b1 @b2 <хвилини> [заголовок постера] — лише суперадмін і лише в групі.
const MATCH_THEMES: Record<string, string> = {
  'led-vogon': 'led-vogon',
  led: 'led-vogon',
  'лід-вогонь': 'led-vogon',
  lazer: 'lazer',
  laser: 'lazer',
  'лазер': 'lazer',
};
const MATCH_USAGE =
  'Формат: /match [тема] @a1 @a2 @b1 @b2 хвилини [заголовок]\n' +
  'Наприклад: /match lazer @a1 @a2 @b1 @b2 20 Фінал Kyiv Open\n\n' +
  'Перші два ніки — пара А, наступні два — пара Б. Замість ніка можна @прізвище — бот знайде гравця в базі. Тема — led-vogon (типова) або lazer. Таймер — від 1 до 60 хвилин. ' +
  "Заголовок постера — необов'язково (без нього — назва чату й дата).";
const matchRateUrl = (playerId: string) => `${SITE}?from=match#/player/${playerId}/rate`;
const kyivTime = (d: Date) => d.toLocaleTimeString('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit' });
const kyivDate = (d: Date) => d.toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit' });

type MatchCmd = { theme: string; nicks: string[]; minutes: number; event: string };
function parseMatch(args: string): MatchCmd | { error: string } {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { error: MATCH_USAGE };
  let i = 0;
  let theme = 'led-vogon';
  if (!tokens[0].startsWith('@') && !/^\d+$/.test(tokens[0])) {
    const t = MATCH_THEMES[tokens[0].toLowerCase()];
    if (!t) return { error: `Невідома тема «${tokens[0]}». Є: led-vogon (типова), lazer.\n\n${MATCH_USAGE}` };
    theme = t;
    i = 1;
  }
  const nicks: string[] = [];
  // нік — будь-який текст після @ (людини може не бути в Telegram чи в базі — тоді вона буде силуетом);
  // чи стане він тегом із сповіщенням, вирішує сам Telegram
  for (; nicks.length < 4 && i < tokens.length && tokens[i].startsWith('@'); i++) {
    const nick = tokens[i].slice(1).toLowerCase();
    if (!nick) return { error: `Після @ потрібен нік.\n\n${MATCH_USAGE}` };
    if (nick.length > 32) return { error: `Занадто довгий нік «${tokens[i]}» (до 32 символів).` };
    nicks.push(nick);
  }
  if (nicks.length < 4) return { error: `Потрібно чотири ніки через @.\n\n${MATCH_USAGE}` };
  const dup = nicks.find((n, k) => nicks.indexOf(n) !== k);
  if (dup) return { error: `@${dup} стоїть у матчі двічі.` };
  const minutes = Number(tokens[i]);
  if (!/^\d+$/.test(tokens[i] ?? '') || minutes < 1 || minutes > 60) {
    return { error: `Після ніків — таймер у хвилинах, від 1 до 60.\n\n${MATCH_USAGE}` };
  }
  const event = tokens.slice(i + 1).join(' ').slice(0, 40).trim();
  return { theme, nicks, minutes, event };
}

type MatchPlayer = { nick: string; id: string | null; full_name: string | null };
const matchName = (p: MatchPlayer) =>
  p.id && p.full_name ? `<a href="${matchRateUrl(p.id)}">${esc(p.full_name.trim().split(/\s+/)[0])}</a>` : esc('@' + p.nick);
const matchPairs = (ps: MatchPlayer[]) => `${matchName(ps[0])} / ${matchName(ps[1])} 🆚 ${matchName(ps[2])} / ${matchName(ps[3])}`;
const MATCH_RATE_LINE = `⭐ Оцініть гравців у <a href="${SITE}?from=match">Padel LVL</a> — натисніть на прізвище.`;

/** Пост без рядка про голосування (його функція match-tick замінює на «закрито»). */
function matchPost(ps: MatchPlayer[], event: string | null): string {
  return [
    `⚔️ <b>Прогноз матчу</b>${event ? ` · ${esc(event)}` : ''}`,
    '',
    `🔵 ${matchName(ps[0])} / ${matchName(ps[1])}`,
    '🆚',
    `🔴 ${matchName(ps[2])} / ${matchName(ps[3])}`,
    '',
    `👥 ${ps.map((p) => esc('@' + p.nick)).join(' ')}`,
    ...(ps.some((p) => p.id) ? [MATCH_RATE_LINE] : []),
  ].join('\n');
}

// ================= Сервер =================
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) return json({ error: 'no token' }, 500);
  const secret = await webhookSecret(token);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  // власний профіль гравця за Telegram id
  const ownPlayer = async (telegramId: number | undefined) => {
    if (!telegramId) return null;
    const { data: prof } = await admin.from('profiles').select('id').eq('telegram_id', telegramId).maybeSingle();
    if (!prof) return null;
    const { data: pl } = await admin.from('players').select('id').eq('owner_id', prof.id).limit(1).maybeSingle();
    return pl as { id: string } | null;
  };
  const tg = (method: string, body: unknown) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  const log = (chatId: number, chatType: string, cmd: string, found: number | null = null, user: number | null = null) =>
    admin.from('bot_log').insert({ chat_id: chatId, chat_type: chatType, cmd, found, tg_user: user });

  // ---- оновлення від Telegram ----
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== null) {
    if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return json({ error: 'forbidden' }, 403);
    try {
      const upd = await req.json();

      // ---- вбудований режим: @padel_lvl_bot у будь-якому чаті ----
      if (upd.inline_query?.id) {
        const q = upd.inline_query;
        const query = String(q.query ?? '').trim();
        // з текстом — пошук гравця (для всіх)
        if (query.length >= 2) {
          const found = search(query, await loadPlayers(admin)).slice(0, 10);
          await tg('answerInlineQuery', {
            inline_query_id: q.id,
            cache_time: 60,
            results: found.map((p) => ({
              type: 'article',
              id: p.id,
              title: `${p.full_name} — ${effective(p).level == null ? 'без оцінок' : levelCode(effective(p).level!)}`,
              description: [regionShort(p.city), levelLine(p).replace(/<[^>]+>/g, ''), p.clubs ? 'тренер' : ''].filter(Boolean).join(' · '),
              input_message_content: { message_text: playerText(p), parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
              reply_markup: profileKeyboard(p.id),
            })),
            ...(found.length ? {} : { button: { text: 'Гравця не знайдено — додати на сайті', start_parameter: 'add' } }),
          });
          return json({ ok: true });
        }
        // порожній запит — власне запрошення оцінити (ідея 6)
        const pl = await ownPlayer(q.from?.id);
        if (!pl) {
          await tg('answerInlineQuery', {
            inline_query_id: q.id,
            results: [],
            cache_time: 30,
            is_personal: true,
            button: { text: 'Спершу створіть профіль на сайті', start_parameter: 'inline' },
          });
          return json({ ok: true });
        }
        const { data: share } = await admin.from('card_share').select('file_id').eq('player_id', pl.id).maybeSingle();
        const results: unknown[] = [];
        if (share?.file_id) {
          results.push({ type: 'photo', id: 'card', photo_file_id: share.file_id, caption: TEXT.invite, reply_markup: rateKeyboard(pl.id) });
        }
        results.push({
          type: 'article',
          id: 'text',
          title: 'Попросити оцінити мій рівень',
          description: share?.file_id ? 'Текстом, без картки' : 'Запрошення з кнопкою «Оцінити»',
          input_message_content: { message_text: `${TEXT.invite}\n${rateUrl(pl.id)}`, link_preview_options: { is_disabled: true } },
          reply_markup: rateKeyboard(pl.id),
        });
        await tg('answerInlineQuery', { inline_query_id: q.id, results, cache_time: 30, is_personal: true });
        return json({ ok: true });
      }

      const cb = upd.callback_query;
      // ---- голос у прогнозі матчу (#13): mv:a:<id> / mv:b:<id> ----
      const mv = String(cb?.data ?? '').match(/^mv:([ab]):([0-9a-f-]{36})$/);
      if (cb?.id && mv && cb.from?.id) {
        const res = (await admin.rpc('match_vote', { p_match: mv[2], p_user: cb.from.id, p_side: mv[1] })).data as string | null;
        const pair = mv[1] === 'a' ? 'А' : 'Б';
        const text =
          res === 'new' ? `Ваш голос — за пару ${pair}` :
          res === 'same' ? `Ви вже голосували за пару ${pair}` :
          res === 'changed' ? `Голос змінено: тепер за пару ${pair}` :
          'Голосування вже закрито';
        await tg('answerCallbackQuery', { callback_query_id: cb.id, text });
        if (res === 'new' || res === 'changed') {
          await log(cb.message?.chat?.id ?? cb.from.id, String(cb.message?.chat?.type ?? 'group'), 'match_vote', null, cb.from.id);
        }
        return json({ ok: true });
      }

      // ---- кнопки під нагадуванням про переоцінку (#11) ----
      if (cb?.id) {
        const mm = String(cb.data ?? '').match(/^([rt])([ks]):([0-9a-f-]{36})$/);
        if (!mm || !cb.from?.id) {
          await tg('answerCallbackQuery', { callback_query_id: cb.id });
          return json({ ok: true });
        }
        const test = mm[1] === 't';
        const m = [mm[0], mm[2], mm[3]]; // m[1] — дія, m[2] — гравець
        const action = m[1] === 'k' ? 'keep' : 'skip';
        let name: string | null = null;
        if (test) {
          const { data: pl } = await admin.from('players').select('full_name').eq('id', m[2]).maybeSingle();
          name = pl?.full_name ?? null;
        } else {
          name = (await admin.rpc('rerate_action', { p_telegram_id: cb.from.id, p_player: m[2], p_action: action })).data as string | null;
        }
        if (!name) {
          await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Не вдалося: гравця чи вашого акаунта вже немає' });
          return json({ ok: true });
        }
        if (!test) await log(cb.from.id, 'private', action === 'keep' ? 'rerate_keep' : 'rerate_skip');
        await tg('answerCallbackQuery', {
          callback_query_id: cb.id,
          text:
            (test ? '🧪 Тест, нічого не змінено. ' : '') +
            (action === 'keep' ? `Оцінку ${name} підтверджено. Нагадаю через 3 місяці.` : `Більше не нагадуватиму про ${name}.`),
        });
        // прибрати кнопки цього гравця й позначити рядок у тексті
        const msg = cb.message;
        if (msg?.chat?.id && msg.message_id) {
          const rows = (msg.reply_markup?.inline_keyboard ?? []) as { text: string; callback_data?: string; url?: string }[][];
          const row = rows.find((r) => r.some((b) => b.callback_data?.endsWith(m[2])));
          const num = row?.[0]?.text.match(/^(\d+)/)?.[1];
          const keep = rows.filter((r) => r !== row);
          let text = String(msg.text ?? '');
          if (num) text = text.replace(new RegExp(`^${num}\\. `, 'm'), `${num}. ${action === 'keep' ? '✅' : '💤'} `);
          await tg('editMessageText', {
            chat_id: msg.chat.id,
            message_id: msg.message_id,
            text,
            link_preview_options: { is_disabled: true },
            reply_markup: { inline_keyboard: keep },
          });
        }
        return json({ ok: true });
      }

      // ---- бота додали в чат / прибрали з чату; користувач заблокував або розблокував бота ----
      const member = upd.my_chat_member;
      if (member?.chat?.id) {
        const status = member.new_chat_member?.status;
        if (member.chat.type === 'private' && member.from?.id) {
          if (status === 'kicked') await admin.rpc('bot_set_notify', { p_telegram_id: member.from.id, p_blocked: true });
          if (status === 'member') await admin.rpc('bot_set_notify', { p_telegram_id: member.from.id, p_blocked: false });
          return json({ ok: true });
        }
        if (member.chat.type === 'group' || member.chat.type === 'supergroup') {
          const inChat = status === 'member' || status === 'administrator';
          const was = member.old_chat_member?.status;
          const joined = inChat && was !== 'member' && was !== 'administrator';
          const { data: known } = await admin.from('bot_chats').select('blocked_at').eq('chat_id', member.chat.id).maybeSingle();
          // заблокований суперадміном чат: бота додали знову — одразу виходимо, без привітання
          if (inChat && known?.blocked_at) {
            await tg('leaveChat', { chat_id: member.chat.id });
            await admin.from('bot_chats').update({ removed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('chat_id', member.chat.id);
            return json({ ok: true });
          }
          const count = joined ? await tg('getChatMemberCount', { chat_id: member.chat.id }) : null;
          await admin.from('bot_chats').upsert({
            chat_id: member.chat.id,
            type: member.chat.type,
            title: String(member.chat.title ?? '').slice(0, 200) || null,
            removed_at: inChat ? null : new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...(joined ? { added_at: new Date().toISOString() } : {}),
            ...(count?.ok ? { members: count.result, members_at: new Date().toISOString() } : {}),
          });
          if (joined) {
            await tg('sendMessage', { chat_id: member.chat.id, text: TEXT.group, link_preview_options: { is_disabled: true } });
          }
        }
        return json({ ok: true });
      }

      // ---- повідомлення ----
      const msg = upd.message;
      const chatType = String(msg?.chat?.type ?? '');
      if (!msg || !msg.from?.id || !['private', 'group', 'supergroup'].includes(chatType)) return json({ ok: true });
      const isPrivate = chatType === 'private';
      const raw = String(msg.text ?? '').trim();
      if (!raw) return json({ ok: true });
      // команда й адресат: /lvl@padel_lvl_bot — нам; /lvl@other_bot — не нам
      const head = raw.match(/^\/([a-z_]+)(?:@([a-z0-9_]+))?/i);
      if (head?.[2] && head[2].toLowerCase() !== BOT_USERNAME) return json({ ok: true });
      let cmd = head ? head[1].toLowerCase() : '';
      const args = head ? raw.slice(head[0].length) : raw;
      // в особистих текст без команди — це пошук гравця
      if (!head && isPrivate) cmd = 'lvl';
      if (!head && !isPrivate) return json({ ok: true });

      // група: заблокована суперадміном — виходимо; заодно раз на добу оновлюємо назву й кількість учасників
      if (!isPrivate) {
        const { data: ch } = await admin.from('bot_chats').select('blocked_at, members_at').eq('chat_id', msg.chat.id).maybeSingle();
        if (ch?.blocked_at) {
          await tg('leaveChat', { chat_id: msg.chat.id });
          await admin.from('bot_chats').update({ removed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('chat_id', msg.chat.id);
          return json({ ok: true });
        }
        if (!ch || !ch.members_at || Date.now() - new Date(ch.members_at).getTime() > 86_400_000) {
          const count = await tg('getChatMemberCount', { chat_id: msg.chat.id });
          await admin.from('bot_chats').upsert({
            chat_id: msg.chat.id,
            type: chatType,
            title: String(msg.chat.title ?? '').slice(0, 200) || null,
            removed_at: null,
            updated_at: new Date().toISOString(),
            ...(count?.ok ? { members: count.result, members_at: new Date().toISOString() } : {}),
          });
        }
      }

      const reply = (text: string, extra: Record<string, unknown> = {}) =>
        tg('sendMessage', {
          chat_id: msg.chat.id,
          text,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          ...(isPrivate ? {} : { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } }),
          ...extra,
        });

      // ---- прогноз матчу (#13): лише суперадмін; від інших — мовчки ігноруємо ----
      if (cmd === 'match') {
        const { data: sa } = await admin.from('profiles').select('is_superadmin').eq('telegram_id', msg.from.id).maybeSingle();
        if (!sa?.is_superadmin) return json({ ok: true });
        // суперадміну — в особисті; якщо не вийшло (бот у нього не запущений) — відповіддю в чат
        const dm = async (text: string) => {
          const r = await tg('sendMessage', { chat_id: msg.from.id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
          if (!r?.ok && !isPrivate) await reply(text);
        };
        if (isPrivate) {
          await reply('Прогноз матчу запускається в групі: додайте бота в чат і напишіть там /match.\n\n' + esc(MATCH_USAGE));
          return json({ ok: true });
        }
        const parsed = parseMatch(args);
        if ('error' in parsed) {
          await dm('⚠️ Прогноз не опубліковано.\n\n' + esc(parsed.error));
          return json({ ok: true });
        }
        // BOT-06: після @ можна писати й прізвище — якщо такого ніка немає, шукаємо гравця за прізвищем
        // і підставляємо його справжній нік (тоді працює і тег у чаті, і постер).
        const all = await loadPlayers(admin);
        const notes: string[] = [];
        const ambiguous: string[] = [];
        parsed.nicks = parsed.nicks.map((nick) => {
          if (all.some((p) => p.telegram.toLowerCase() === nick)) return nick;
          const c = search(nick, all);
          if (c.length === 1) {
            notes.push(`@${esc(nick)} — це ${esc(c[0].full_name)} (@${esc(c[0].telegram)}).`);
            return c[0].telegram.toLowerCase();
          }
          if (c.length > 1) {
            ambiguous.push(`@${esc(nick)} — кілька гравців: ${c.slice(0, 5).map((p) => `${esc(p.full_name)} (@${esc(p.telegram)})`).join(', ')}`);
          }
          return nick;
        });
        if (ambiguous.length) {
          await dm(`⚠️ Прогноз не опубліковано: уточніть гравців ніком.\n\n${ambiguous.join('\n')}`);
          return json({ ok: true });
        }
        const dupNick = parsed.nicks.find((n, k) => parsed.nicks.indexOf(n) !== k);
        if (dupNick) {
          await dm(`⚠️ Прогноз не опубліковано: @${esc(dupNick)} стоїть у матчі двічі.`);
          return json({ ok: true });
        }
        const { data: found, error: lookErr } = await admin.rpc('match_lookup', { p_nicks: parsed.nicks });
        if (lookErr) throw lookErr;
        const ps = (found ?? []) as MatchPlayer[];
        const now = new Date();
        const ends = new Date(now.getTime() + parsed.minutes * 60_000);
        const chatTitle = String(msg.chat.title ?? '').trim();
        const event = parsed.event || `${chatTitle.slice(0, 30) || 'Прогноз матчу'} · ${kyivDate(now)}`;
        const post = matchPost(ps, parsed.event || null);
        const id = crypto.randomUUID();
        const { error: insErr } = await admin.from('matches').insert({
          id,
          chat_id: msg.chat.id,
          chat_title: chatTitle.slice(0, 200) || null,
          created_by: msg.from.id,
          theme: parsed.theme,
          event,
          nicks: parsed.nicks,
          post_text: post,
          caption: `⚔️ Прогноз матчу: ${matchPairs(ps)}${ps.some((p) => p.id) ? `\n${MATCH_RATE_LINE}` : ''}`,
          ends_at: ends.toISOString(),
        });
        if (insErr) throw insErr;
        const sent = await tg('sendMessage', {
          chat_id: msg.chat.id,
          text: `${post}\n\n🗳 Хто переможе? Голосування до <b>${kyivTime(ends)}</b> — результат покажемо на постері з характеристиками гравців.`,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: {
            inline_keyboard: [[
              { text: '🔵 Перемога пари А', callback_data: `mv:a:${id}` },
              { text: '🔴 Перемога пари Б', callback_data: `mv:b:${id}` },
            ]],
          },
        });
        if (!sent?.ok) {
          await admin.from('matches').delete().eq('id', id);
          await dm(`⚠️ Прогноз не опубліковано: ${esc(String(sent?.description ?? 'Telegram не прийняв повідомлення'))}`);
          return json({ ok: true });
        }
        await admin.from('matches').update({ message_id: sent.result.message_id }).eq('id', id);
        const missing = ps.filter((p) => !p.id);
        await log(msg.chat.id, chatType, 'match_start', 4 - missing.length, msg.from.id);
        const del = await tg('deleteMessage', { chat_id: msg.chat.id, message_id: msg.message_id });
        notes.push(
          ...missing.map((p) => `@${esc(p.nick)} немає в Padel LVL — буде силует.`),
          ...(del?.ok ? [] : ['Не вдалося прибрати команду з чату — зробіть бота адміном із правом видаляти повідомлення.']),
        );
        if (notes.length) await dm(`ℹ️ Прогноз опубліковано${chatTitle ? ` у «${esc(chatTitle)}»` : ''}.\n\n${notes.join('\n')}`);
        return json({ ok: true });
      }

      if (cmd === 'lvl' || cmd === 'check') {
        const allowed = (await admin.rpc('bot_allowed', { p_chat: msg.chat.id, p_user: msg.from.id })).data as string | null;
        if (allowed === 'chat') {
          await log(msg.chat.id, chatType, 'limit', null, msg.from.id);
          return json({ ok: true }); // ліміт на чат: мовчимо, щоб бот не став спамом
        }
        if (allowed === 'user') {
          await log(msg.chat.id, chatType, 'limit', null, msg.from.id);
          await reply('⏳ Ліміт — 30 команд на добу. Спробуйте завтра.');
          return json({ ok: true });
        }
      }

      if (cmd === 'lvl') {
        const query = args.trim().split('\n')[0].trim();
        if (!query) {
          await reply(esc(TEXT.lvlUsage));
          return json({ ok: true });
        }
        const found = search(query, await loadPlayers(admin));
        await log(msg.chat.id, chatType, 'lvl', found.length, msg.from.id);
        if (!found.length) {
          // звичайний текст в особистих («привіт») — підказка, а не «такого гравця немає» (BOT-03)
          await reply(
            head
              ? `Такого гравця ще немає. Додати його можна на сайті (кнопка «+ Додати гравця»): ${SITE}?from=tg#/`
              : `Не знайшов гравця «${esc(query.slice(0, 60))}». Напишіть прізвище або @нік гравця, наприклад: Гущак.\n\n/help — що я вмію.`,
          );
        } else if (found.length === 1) {
          await reply(playerText(found[0]), { reply_markup: profileKeyboard(found[0].id) });
        } else {
          const top = found.slice(0, 5);
          const lines = top.map((p, i) => `${i + 1}. ${esc(p.full_name)}${p.city ? ` · ${esc(regionShort(p.city))}` : ''} — ${levelLine(p)}${p.clubs ? ' · тренер' : ''}`);
          if (found.length > 5) lines.push(`…і ще ${found.length - 5}. Уточніть ім'я.`);
          await reply(`Знайдено ${found.length}:\n\n${lines.join('\n')}`, {
            reply_markup: { inline_keyboard: top.map((p, i) => [{ text: `${i + 1}. ${p.full_name}`, url: profileUrl(p.id) }]) },
          });
        }
        return json({ ok: true });
      }

      if (cmd === 'check') {
        // Лише Pro (адміністраторство Pro не дає — як на сайті); суперадмін має Pro завжди.
        const { data: prof } = await admin.from('profiles').select('is_superadmin, pro_until').eq('telegram_id', msg.from.id).maybeSingle();
        const allowed = !!prof && (prof.is_superadmin || (prof.pro_until && new Date(prof.pro_until) > new Date()));
        if (!allowed) {
          await log(msg.chat.id, chatType, 'check', -1, msg.from.id);
          await reply(esc(TEXT.checkPro), { reply_markup: { inline_keyboard: [[{ text: 'Що дає Pro', url: `${SITE}?from=tg#/pro` }]] } });
          return json({ ok: true });
        }
        // «/check C» і список з нового рядка; або «/check C Гущак / Петренко» в одному рядку
        const lines = args.trimStart().split('\n');
        const [first = '', ...restOfFirst] = (lines[0] ?? '').trim().split(/\s+/);
        const category = parseCategory(first);
        const list = [restOfFirst.join(' '), ...lines.slice(1)].filter((l) => l.trim());
        if (!category || !list.length) {
          await reply(esc(TEXT.checkUsage));
          return json({ ok: true });
        }
        const res = checkReport(category, list, await loadPlayers(admin));
        await log(msg.chat.id, chatType, 'check', res.found, msg.from.id);
        await reply(res.text);
        return json({ ok: true });
      }

      if (!isPrivate) {
        // у групі відповідаємо лише на свої команди; /start і /help — коротка довідка
        if (cmd === 'start' || cmd === 'help') await tg('sendMessage', { chat_id: msg.chat.id, text: TEXT.group, link_preview_options: { is_disabled: true } });
        return json({ ok: true });
      }

      let text = TEXT.help;
      if (cmd === 'start' || cmd === 'stop') {
        const stop = cmd === 'stop';
        const { data } = await admin.rpc('bot_set_notify', { p_telegram_id: msg.from.id, p_stopped: stop, p_blocked: false });
        text = data === 'none' ? TEXT.none : stop ? TEXT.off : TEXT.on;
      }
      await tg('sendMessage', { chat_id: msg.chat.id, text, link_preview_options: { is_disabled: true } });
    } catch (e) {
      console.error(e);
    }
    return json({ ok: true }); // Telegram повторює оновлення, доки не отримає 200
  }

  // ---- запити із сайту (зі своїм JWT) ----
  try {
    const body = await req.json().catch(() => ({}));
    if (!body?.setup && !body?.invite && !body?.rerate_test) return json({ error: 'bad request' }, 400);
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!caller?.user) return json({ error: 'Потрібно увійти' }, 401);

    // «Попросити оцінку» через бота: надіслати власнику запрошення (з карткою, якщо сайт її передав)
    if (body.invite) {
      const uid = caller.user.id;
      const { data: pl } = await admin.from('players').select('id, owner_id').eq('id', String(body.player_id ?? '')).maybeSingle();
      if (!pl || pl.owner_id !== uid) return json({ error: 'Просити оцінку можна лише для свого профілю' }, 403);
      const { data: me } = await admin.from('profiles').select('telegram_id').eq('id', uid).single();
      const keyboard = {
        inline_keyboard: [
          [{ text: '📨 Надіслати знайомому', switch_inline_query: '' }],
          [{ text: 'Відкрити мій профіль', url: profileUrl(pl.id) }],
        ],
      };
      const image = typeof body.image === 'string' ? body.image : null;
      let res: { ok?: boolean; error_code?: number; description?: string; result?: { photo?: { file_id: string }[] } };
      if (image) {
        if (!new RegExp(`^${uid}/[\\w.-]+\\.jpg$`).test(image)) return json({ error: 'bad image' }, 400);
        const { data: file, error } = await admin.storage.from('card-share').download(image);
        if (error || !file) return json({ error: 'Не вдалося прочитати картинку картки' }, 500);
        const fd = new FormData();
        fd.append('chat_id', String(me!.telegram_id));
        fd.append('photo', file, 'card.jpg');
        fd.append('caption', TEXT.ready(true));
        fd.append('reply_markup', JSON.stringify(keyboard));
        res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: fd }).then((r) => r.json());
        await admin.storage.from('card-share').remove([image]); // Telegram уже зберіг фото в себе
        const fileId = res.ok ? res.result?.photo?.at(-1)?.file_id : null;
        if (fileId) await admin.from('card_share').upsert({ player_id: pl.id, file_id: fileId, updated_at: new Date().toISOString() });
      } else {
        res = await tg('sendMessage', { chat_id: me!.telegram_id, text: TEXT.ready(false), reply_markup: keyboard });
        await admin.from('card_share').delete().eq('player_id', pl.id); // картки немає — і вбудований режим без неї
      }
      if (!res.ok) {
        const blocked = res.error_code === 403 || /chat not found/i.test(res.description ?? '');
        return json({ sent: false, reason: blocked ? 'blocked' : 'error', message: res.description ?? null });
      }
      return json({ sent: true, card: !!image });
    }

    const { data: prof } = await admin.from('profiles').select('is_superadmin, telegram_id').eq('id', caller.user.id).single();
    if (!prof?.is_superadmin) return json({ error: 'Лише для суперадміністратора' }, 403);

    // ---- вивести бота з чату й заблокувати чат (повторне додавання — бот одразу вийде) ----
    if (body.leave_chat) {
      const chatId = Number(body.leave_chat);
      if (!Number.isSafeInteger(chatId) || chatId >= 0) return json({ error: 'Некоректний чат' }, 400);
      const { data: ch } = await admin.from('bot_chats').select('chat_id').eq('chat_id', chatId).maybeSingle();
      if (!ch) return json({ error: 'Чат не знайдено' }, 404);
      const reason = String(body.reason ?? '').trim().slice(0, 300) || null;
      await admin.from('bot_chats').update({ blocked_at: new Date().toISOString(), blocked_reason: reason, updated_at: new Date().toISOString() }).eq('chat_id', chatId);
      const res = await tg('leaveChat', { chat_id: chatId });
      // бота вже немає в чаті — теж гаразд: блокування збережено
      const gone = res?.ok || /not a member|chat not found|kicked/i.test(res?.description ?? '');
      if (gone) await admin.from('bot_chats').update({ removed_at: new Date().toISOString() }).eq('chat_id', chatId).is('removed_at', null);
      return json({ left: !!res?.ok, blocked: true, message: res?.ok ? null : (res?.description ?? null) });
    }

    // ---- тестове нагадування про переоцінку (#11): суперадміну в особисті, про вказаного гравця ----
    if (body.rerate_test) {
      const found = search(String(body.rerate_test), await loadPlayers(admin));
      if (!found.length) return json({ error: 'Гравця не знайдено' }, 404);
      if (found.length > 1) return json({ error: `Кілька збігів: ${found.slice(0, 5).map((p) => p.full_name).join(', ')} — уточніть` }, 400);
      const p = found[0];
      const { data: v } = await admin.from('votes').select('level').eq('player_id', p.id).eq('voter_id', caller.user.id).maybeSingle();
      const msg = buildRerate([{ id: p.id, name: p.full_name, level: v?.level ?? null }], true);
      const res = await tg('sendMessage', {
        chat_id: prof.telegram_id,
        text: msg.text,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: msg.buttons },
      });
      if (!res.ok) return json({ error: `Telegram: ${res.description ?? 'не вдалося надіслати'}` }, 502);
      return json({ sent: true, player: p.full_name });
    }

    // ---- підключення вебхука (суперадмін) ----

    const info = await tg('getWebhookInfo', {});
    const current = info?.result?.url ?? '';
    if (current && current !== SELF_URL && !body.force) {
      return json({ connected: false, current, message: 'У бота вже є інший вебхук — не замінюємо без force' });
    }
    if (body.check) return json({ connected: current === SELF_URL, current, pending: info?.result?.pending_update_count ?? 0, last_error: info?.result?.last_error_message ?? null });
    const set = await tg('setWebhook', {
      url: SELF_URL,
      secret_token: secret,
      allowed_updates: ['message', 'my_chat_member', 'inline_query', 'callback_query'],
    });
    await tg('setMyCommands', {
      commands: [
        { command: 'lvl', description: 'Рівень гравця: /lvl Прізвище' },
        { command: 'check', description: 'Перевірка заявок: /check C + список пар (Pro)' },
        { command: 'start', description: 'Увімкнути сповіщення' },
        { command: 'stop', description: 'Вимкнути сповіщення' },
        { command: 'help', description: 'Що вміє бот' },
      ],
    });
    await tg('setMyCommands', {
      scope: { type: 'all_group_chats' },
      commands: [
        { command: 'lvl', description: 'Рівень гравця: /lvl Прізвище' },
        { command: 'check', description: 'Перевірка заявок: /check C + список пар (Pro)' },
      ],
    });
    return json({ connected: !!set?.ok, current: SELF_URL, message: set?.description ?? null });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
