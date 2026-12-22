// Усі звернення до Supabase. Права перевіряє база (RLS і security definer функції),
// тому клієнт просто викликає потрібне й показує зрозумілу помилку.
import { foldName } from './names';
import { getSupabase } from './supabase';
import type { Letter } from './levels';
import { selfMismatch, systemScore } from './score';
import { emptySkills, SKILLS, skillArgs, type Skills } from './skills';
import {
  emptyStats,
  type Player,
  type PlayerBadges,
  type PlayerFlag,
  type PlayerInput,
  type PlayerLinks,
  type PlayerPro,
  type PlayerRow,
  type PlayerSources,
  type PlayerStats,
  type Profile,
  type Voter,
} from './types';

const db = () => getSupabase();

export const NETWORK_ERROR = "Немає зв'язку з сервером. Перевірте інтернет і спробуйте ще раз.";

/** Помилка запиту → зрозумілий текст українською (RATE-API-04): без англійських технічних повідомлень і адреси сервера. */
function fail(error: { code?: string; message: string } | null): void {
  if (!error) return;
  const msg = error.message ?? '';
  if (error.code === '23505') throw new Error('Гравець з таким Telegram уже є в базі');
  if (error.code === '23514') throw new Error('Перевірте поля: якесь значення не пройшло перевірку');
  if (error.code === '42501') throw new Error('Недостатньо прав для цієї дії');
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)) throw new Error(NETWORK_ERROR);
  if (error.code === '57014' || /statement timeout/i.test(msg)) throw new Error('Сервер зараз перевантажений — спробуйте ще раз за хвилину.');
  // повідомлення бази з наших перевірок — українською; решта (англійські технічні) — загальний текст
  if (!/[А-Яа-яІіЇїЄєҐґ]/.test(msg)) throw new Error('Сервер тимчасово не відповідає — спробуйте ще раз.');
  throw new Error(msg);
}

function normStats(s: PlayerStats): PlayerStats {
  return {
    ...s,
    community_avg: s.community_avg == null ? null : Number(s.community_avg),
    admin_avg: s.admin_avg == null ? null : Number(s.admin_avg),
    distribution: s.distribution ?? Array(9).fill(0),
  };
}

function assemble(
  p: Player,
  stats: Map<string, PlayerStats>,
  flags: PlayerFlag[],
  sources: Map<string, PlayerSources>,
  pro: Map<string, PlayerPro>,
): PlayerRow {
  const s = stats.get(p.id) ?? emptyStats(p.id);
  const system = systemScore(s);
  return {
    ...p,
    stats: s,
    system,
    mismatch: selfMismatch(p.self_level, system, s),
    flags: flags.filter((f) => f.player_id === p.id),
    sources: sources.get(p.id) ?? null,
    pro: pro.get(p.id) ?? null,
    badges: { is_admin: false, is_pro: false },
  };
}

/** Список гравців. Pro-дані приходять лише тим, кому їх можна бачити (інакше порожня вибірка). */
function badgeIndex(data: unknown): Map<string, PlayerBadges> {
  return new Map(
    ((data ?? []) as Array<PlayerBadges & { player_id: string }>).map((b) => [
      b.player_id,
      { is_admin: b.is_admin, is_pro: b.is_pro, is_coach: !!b.is_coach },
    ]),
  );
}

export async function listPlayers(withPro: boolean): Promise<PlayerRow[]> {
  const [players, stats, flags, sources, badges, pro] = await Promise.all([
    db().from('players').select('*').order('full_name'),
    db().from('player_stats').select('*'),
    db().from('player_flags_public').select('*'),
    db().from('player_sources').select('*'),
    db().from('player_badges').select('*'),
    withPro ? db().from('player_pro').select('*') : Promise.resolve({ data: [], error: null }),
  ]);
  fail(players.error);
  fail(stats.error);
  const statsMap = new Map((stats.data as PlayerStats[]).map((s) => [s.player_id, normStats(s)]));
  const srcMap = new Map(((sources.data ?? []) as PlayerSources[]).map((s) => [s.player_id, s]));
  const proMap = new Map(((pro.data ?? []) as PlayerPro[]).map((s) => [s.player_id, s]));
  const badgeMap = badgeIndex(badges.data);
  return (players.data as Player[]).map((p) => ({
    ...assemble(p, statsMap, (flags.data ?? []) as PlayerFlag[], srcMap, proMap),
    badges: badgeMap.get(p.id) ?? { is_admin: false, is_pro: false },
  }));
}

/** withPro = false (гість) — без запиту player_pro: гостю він усе одно відповідає 401 (PROPAGE-09). */
export async function getPlayer(id: string, withPro = true): Promise<PlayerRow | null> {
  // битий id з обрізаного посилання — це «не знайдено», а не помилка бази
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const [player, stats, flags, sources, badge, pro] = await Promise.all([
    db().from('players').select('*').eq('id', id).maybeSingle(),
    db().from('player_stats').select('*').eq('player_id', id).maybeSingle(),
    db().from('player_flags_public').select('*').eq('player_id', id),
    db().from('player_sources').select('*').eq('player_id', id).maybeSingle(),
    db().from('player_badges').select('*').eq('player_id', id).maybeSingle(),
    withPro ? db().from('player_pro').select('*').eq('player_id', id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  fail(player.error);
  if (!player.data) return null;
  const p = player.data as Player;
  const row = assemble(
    p,
    new Map(stats.data ? [[id, normStats(stats.data as PlayerStats)]] : []),
    (flags.data ?? []) as PlayerFlag[],
    new Map(sources.data ? [[id, sources.data as PlayerSources]] : []),
    new Map(pro.data ? [[id, pro.data as PlayerPro]] : []),
  );
  const b = badge.data as (PlayerBadges & { player_id: string }) | null;
  return { ...row, badges: { is_admin: !!b?.is_admin, is_pro: !!b?.is_pro, is_coach: !!b?.is_coach } };
}

export async function getMyPlayer(userId: string): Promise<Player | null> {
  const { data, error } = await db().from('players').select('*').eq('owner_id', userId).maybeSingle();
  fail(error);
  return (data as Player) ?? null;
}

export async function createPlayer(input: PlayerInput): Promise<Player> {
  const { data, error } = await db().from('players').insert(input).select('*').single();
  fail(error);
  return data as Player;
}

export async function updatePlayer(id: string, patch: Partial<PlayerInput>): Promise<Player> {
  const { data, error } = await db().from('players').update(patch).eq('id', id).select('*').single();
  fail(error);
  return data as Player;
}

export async function saveLinks(playerId: string, links: PlayerLinks): Promise<void> {
  const { error } = await db().rpc('save_player_links', {
    p_player: playerId,
    p_rankedin_id: links.rankedin_id,
    p_dropball_url: links.dropball_url,
    p_racketid: links.racketid_rating,
    p_pado_elo: links.pado_elo,
  });
  fail(error);
}

/** Просить сервер підтягнути Rankedin, УПФ і DropBall. */
export async function syncPlayer(playerId: string, force = false): Promise<string[]> {
  const { data, error } = await db().functions.invoke('sync-player', { body: { player_id: playerId, force } });
  if (error) throw new Error('Не вдалося оновити рейтинги');
  if (data?.skipped === 'fresh') return ['Рейтинги вже оновлювалися менше ніж 5 хвилин тому — спробуйте трохи пізніше.'];
  return (data?.errors as string[]) ?? [];
}

/** Фото кладеться в теку користувача <uid>/ (так вимагає політика сховища); WebP, якщо браузер уміє. */
export async function uploadPhoto(blob: Blob): Promise<string> {
  const { data } = await db().auth.getUser();
  if (!data.user) throw new Error('Потрібно увійти');
  const type = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const path = `${data.user.id}/${crypto.randomUUID()}.${type === 'image/webp' ? 'webp' : 'jpg'}`;
  const { error } = await db().storage.from('photos').upload(path, blob, { contentType: type, cacheControl: '31536000' });
  fail(error);
  return db().storage.from('photos').getPublicUrl(path).data.publicUrl;
}

/** Видалити своє старе фото після заміни (чужі й старі спільні файли не чіпаємо). */
export async function deleteOwnPhoto(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const { data } = await db().auth.getUser();
  const marker = '/storage/v1/object/public/photos/';
  const path = url.includes(marker) ? decodeURIComponent(url.split(marker)[1]) : '';
  if (!data.user || !path.startsWith(`${data.user.id}/`)) return;
  const { data: removed, error } = await db().storage.from('photos').remove([path]);
  fail(error);
  if (!removed?.length) console.warn('Старе фото не видалено:', path);
}

export async function uploadVoice(playerId: string, blob: Blob): Promise<void> {
  const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
  const path = `${playerId}/${Date.now()}.${ext}`;
  const { error } = await db().storage.from('voices').upload(path, blob, { contentType: blob.type.split(';')[0] });
  fail(error);
  const { error: e2 } = await db().rpc('set_my_voice', { p_path: path });
  fail(e2);
}

export async function voiceUrl(path: string): Promise<string> {
  const { data, error } = await db().storage.from('voices').createSignedUrl(path, 600);
  fail(error);
  return data!.signedUrl;
}

// ---------- Голоси ----------

export async function castVote(playerId: string, level: number | null): Promise<void> {
  const { error } = await db().rpc('cast_vote', { p_player: playerId, p_level: level });
  fail(error);
}

export async function getMyVote(playerId: string, userId: string): Promise<number | null> {
  const { data } = await db().from('votes').select('level').eq('player_id', playerId).eq('voter_id', userId).maybeSingle();
  return (data?.level as number) ?? null;
}

export async function getVoters(playerId: string): Promise<Voter[]> {
  const { data, error } = await db().rpc('player_voters', { p_player: playerId });
  fail(error);
  return (data ?? []) as Voter[];
}

// ---------- Позначки адміністраторів ----------

export async function addFlag(playerId: string, direction: 'under' | 'over') {
  const { error } = await db().rpc('add_flag', { p_player: playerId, p_direction: direction });
  fail(error);
}

export async function removeMyFlag(playerId: string) {
  const { error } = await db().rpc('remove_my_flag', { p_player: playerId });
  fail(error);
}

// ---------- Профіль, підписка, адмінка ----------

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await db().from('profiles').select('*').eq('id', userId).maybeSingle();
  fail(error);
  return (data as Profile) ?? null;
}


export interface AdminEntry {
  telegram: string;
  display_name: string | null;
  player_id: string | null;
  is_superadmin: boolean;
  /** Уже входив на сайт (інакше права ввімкнуться під час першого входу). */
  has_profile: boolean;
  created_at: string;
}

export async function listAdmins(): Promise<AdminEntry[]> {
  const { data, error } = await db().rpc('superadmin_list_admins');
  fail(error);
  return (data ?? []) as AdminEntry[];
}

export async function addAdmin(telegram: string): Promise<void> {
  const { error } = await db().rpc('superadmin_add_admin', { p_telegram: telegram });
  fail(error);
}

export async function removeAdmin(telegram: string): Promise<void> {
  const { error } = await db().rpc('superadmin_remove_admin', { p_telegram: telegram });
  fail(error);
}

export interface ProEntry {
  id: number;
  telegram: string;
  display_name: string;
  player_id: string | null;
  source: 'payment' | 'promo';
  starts_at: string;
  ends_at: string;
  note: string | null;
}

/** Активні підписки Pro (для суперадміна). */
export async function listPro(): Promise<ProEntry[]> {
  const { data, error } = await db().rpc('superadmin_list_pro');
  fail(error);
  return (data ?? []) as ProEntry[];
}

/** Безкоштовний Pro (промо) за Telegram-ніком; продовжує поточну підписку. */
/** Повертає, до коли тепер діє Pro (з урахуванням уже наявного строку). */
export async function grantPro(telegram: string, days: number, note: string): Promise<string> {
  const { data, error } = await db().rpc('superadmin_grant_pro', { p_telegram: telegram, p_days: days, p_note: note });
  fail(error);
  return data as string;
}

export async function revokePro(subscriptionId: number): Promise<void> {
  const { error } = await db().rpc('superadmin_revoke_pro', { p_subscription: subscriptionId });
  fail(error);
}

// ---------- Історія рівня ----------

export interface VoteEvent {
  voter_key: number;
  level: number | null;
  is_admin: boolean;
  at: string;
}

/** Журнал голосів гравця (Pro); тих, хто голосує, знеособлено номерами. */
export async function getLevelHistory(playerId: string): Promise<VoteEvent[]> {
  const { data, error } = await db().rpc('player_level_history', { p_player: playerId });
  fail(error);
  return (data ?? []) as VoteEvent[];
}

// ---------- Навички ----------

export interface SkillsSummary {
  self: Skills;
  others: Skills;
  votes: number;
}

export async function getSkills(playerId: string): Promise<SkillsSummary> {
  const { data, error } = await db().rpc('player_skills', { p_player: playerId });
  fail(error);
  const r = ((data ?? [])[0] ?? {}) as Record<string, number | null>;
  const pick = (prefix: string): Skills => {
    const out = emptySkills();
    for (const { key } of SKILLS) out[key] = r[`${prefix}_${key}`] == null ? null : Number(r[`${prefix}_${key}`]);
    return out;
  };
  return { self: pick('self'), others: pick('avg'), votes: Number(r.votes ?? 0) };
}

// ---------- Місце в рейтингу (ідея 2) й середнє категорії (ідея 3) ----------

export type PlayerRank =
  | { rated: false }
  | {
      rated: true;
      letter: Letter;
      sys: number;
      place: number;
      total: number;
      /** скільки рейтингових гравців тієї ж букви мають нижчий рівень */
      weaker: number;
      region: string | null;
      region_place: number | null;
      region_total: number | null;
      /** + — піднявся за 7 днів, − — опустився; null — тиждень тому не мав місця в цій букві */
      week_change: number | null;
    };

/** Своє місце бачить власник, чуже — Pro і суперадмін (перевіряє база). */
export async function getPlayerRank(playerId: string): Promise<PlayerRank> {
  const { data, error } = await db().rpc('player_rank', { p_player: playerId });
  fail(error);
  return data as PlayerRank;
}

export interface CategorySkills {
  players: number;
  skills: Skills;
}

let categoryCache: { at: number; p: Promise<Map<Letter, CategorySkills>> } | null = null;
/** Середні навички кожної букви (Pro). Кеш на 10 хв: цифри змінюються повільно. */
export function getCategorySkills(): Promise<Map<Letter, CategorySkills>> {
  if (!categoryCache || Date.now() - categoryCache.at > 10 * 60_000) {
    const p = Promise.resolve(db().rpc('category_skills')).then(({ data, error }) => {
      fail(error);
      const out = new Map<Letter, CategorySkills>();
      for (const r of (data ?? []) as Record<string, number | string | null>[]) {
        const skills = emptySkills();
        for (const { key } of SKILLS) skills[key] = r[key] == null ? null : Number(r[key]);
        out.set(r.letter as Letter, { players: Number(r.players), skills });
      }
      return out;
    });
    // помилку не кешуємо: наступний виклик спробує ще раз
    p.catch(() => (categoryCache = null));
    categoryCache = { at: Date.now(), p };
  }
  return categoryCache.p;
}

// ---------- Пошук партнера (ідея 5) ----------

/** Кандидат у партнери. skills — шість навичок у порядку SKILLS (Pro): оцінки інших або самооцінка, залежно від списку. */
export interface PartnerCandidate {
  id: string;
  full_name: string;
  photo_url: string;
  telegram: string;
  city: string | null;
  gender: 'm' | 'f' | null;
  level: number;
  /** відсоток схожості 0–100 */
  score: number;
  /** Free: за чим підібрано рівень */
  basis?: 'system' | 'self';
  votes?: number;
  skills?: number[] | null;
}

export type PartnerResult =
  | { pro: false; repeat: boolean; free: PartnerCandidate[] }
  | {
      pro: true;
      me: { id: string; city: string | null; sys: number | null; self_level: number | null; sk_others: number[] | null; sk_self: number[] | null };
      system: PartnerCandidate[];
      self: PartnerCandidate[];
    };

/** Free — пробний підбір (раз на день; повтор того ж дня повертає той самий результат), Pro — два списки по 5. */
export async function searchPartners(): Promise<PartnerResult> {
  const { data, error } = await db().rpc('partner_search');
  fail(error);
  return data as PartnerResult;
}

/** Масив із бази (порядок SKILLS) → об'єкт навичок. */
export function skillsFromArray(a: number[] | null | undefined): Skills | null {
  if (!a || a.length !== SKILLS.length) return null;
  const out = emptySkills();
  SKILLS.forEach(({ key }, i) => (out[key] = a[i] == null ? null : Math.round(Number(a[i]) * 10) / 10));
  return out;
}

/** Свої навички (самооцінка), читає лише власник. */
export async function getMySelfSkills(playerId: string): Promise<Skills | null> {
  const { data } = await db().from('player_self_skills').select('*').eq('player_id', playerId).maybeSingle();
  return (data as Skills) ?? null;
}

export async function setMySkills(skills: Skills): Promise<void> {
  const { error } = await db().rpc('set_my_skills', skillArgs(skills));
  fail(error);
}

export async function getMySkillVote(playerId: string, userId: string): Promise<Skills | null> {
  const { data } = await db().from('skill_votes').select('*').eq('player_id', playerId).eq('voter_id', userId).maybeSingle();
  return (data as Skills) ?? null;
}

export async function castSkills(playerId: string, skills: Skills): Promise<void> {
  const { error } = await db().rpc('cast_skills', { p_player: playerId, ...skillArgs(skills) });
  fail(error);
}

/** Пошук гравця для порівняння: за Telegram-ніком або частиною імені. */
export async function findPlayer(query: string): Promise<Player[]> {
  // кожне слово має трапитися в ніку або імені: «Ларін Дмитро», «дмитро ларін», «@larin» — усе знаходить
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    // лише літери, цифри, _ ' - : решта могла б зламати синтаксис фільтра PostgREST у .or()
    .map((t) => foldName(t.replace(/^@/, '')).replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter(Boolean);
  if (tokens.join('').length < 2) return [];
  let req = db().from('players').select('*');
  for (const t of tokens) req = req.or(`telegram.ilike.%${t}%,name_fold.ilike.%${t}%`);
  const { data, error } = await req.order('full_name').limit(8);
  fail(error);
  return (data ?? []) as Player[];
}

// ---------- Позначки: хто поставив (суперадмін) ----------

export interface AdminFlagEntry {
  id: number;
  direction: 'under' | 'over';
  created_at: string;
  admin_telegram: string | null;
  admin_name: string | null;
  admin_player_id: string | null;
}

export async function superadminPlayerFlags(playerId: string): Promise<AdminFlagEntry[]> {
  const { data, error } = await db().rpc('superadmin_player_flags', { p_player: playerId });
  fail(error);
  return (data ?? []) as AdminFlagEntry[];
}

export async function superadminRemoveFlag(flagId: number): Promise<void> {
  const { error } = await db().rpc('superadmin_remove_flag', { p_flag: flagId });
  fail(error);
}

// ---------- Відгуки ----------

export interface PlayerComment {
  id: number;
  author_name: string;
  author_telegram: string;
  author_player_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
  hidden: boolean;
  mine: boolean;
  /** слова відгуку, які розмиваються (рахує база — сам список слів відкритий лише адміністраторам, GUEST-F-09) */
  bad?: string[];
}

export async function listComments(playerId: string): Promise<PlayerComment[]> {
  const { data, error } = await db().rpc('player_comments_list', { p_player: playerId });
  fail(error);
  return (data ?? []) as PlayerComment[];
}

/** Скільки видимих відгуків про гравця (доступно всім: тизер для Free). */
export async function countComments(playerId: string): Promise<number> {
  const { data, error } = await db().rpc('player_comments_count', { p_player: playerId });
  fail(error);
  return Number(data ?? 0);
}

/** Свій відгук (читає автор, навіть без Pro). */
export async function getMyComment(playerId: string, userId: string): Promise<string | null> {
  const { data } = await db().from('player_comments').select('body').eq('player_id', playerId).eq('author_id', userId).maybeSingle();
  return (data?.body as string) ?? null;
}

/** Порожній текст видаляє відгук. */
export async function saveComment(playerId: string, body: string): Promise<void> {
  const { error } = await db().rpc('save_comment', { p_player: playerId, p_body: body });
  fail(error);
}

export async function hideComment(commentId: number, hidden: boolean): Promise<void> {
  const { error } = await db().rpc('hide_comment', { p_comment: commentId, p_hidden: hidden });
  fail(error);
}

// ---------- Модерація: список нецензурних слів ----------

export interface BadWord {
  pattern: string;
  created_at: string;
}

let badWordsCache: Promise<string[]> | null = null;

/** Список шаблонів (кешується на час сесії сторінки). */
export function getBadWordPatterns(force = false): Promise<string[]> {
  if (!badWordsCache || force) {
    badWordsCache = (async () => {
      const { data } = await db().from('bad_words').select('pattern');
      return ((data ?? []) as { pattern: string }[]).map((r) => r.pattern);
    })();
  }
  return badWordsCache;
}

export async function listBadWords(): Promise<BadWord[]> {
  const { data, error } = await db().from('bad_words').select('pattern, created_at').order('pattern');
  fail(error);
  return (data ?? []) as BadWord[];
}

export async function addBadWord(pattern: string): Promise<void> {
  const { error } = await db().rpc('add_bad_word', { p_pattern: pattern });
  fail(error);
  void getBadWordPatterns(true);
}

export async function removeBadWord(pattern: string): Promise<void> {
  const { error } = await db().rpc('remove_bad_word', { p_pattern: pattern });
  fail(error);
  void getBadWordPatterns(true);
}

// ---------- Посилання для адміна (без самих рейтингів) ----------

export async function adminPlayerLinks(playerId: string): Promise<Pick<PlayerPro, 'rankedin_id' | 'dropball_url' | 'racketid_rating' | 'pado_elo'> | null> {
  const { data, error } = await db().rpc('admin_player_links', { p_player: playerId });
  fail(error);
  return ((data ?? [])[0] as never) ?? null;
}

/** Посилання свого профілю: власнику рядок player_pro видно за RLS і без Pro. */
export async function ownPlayerLinks(playerId: string): Promise<Pick<PlayerPro, 'rankedin_id' | 'dropball_url' | 'racketid_rating' | 'pado_elo'> | null> {
  const { data, error } = await db().from('player_pro').select('rankedin_id, dropball_url, racketid_rating, pado_elo').eq('player_id', playerId).maybeSingle();
  fail(error);
  return (data as never) ?? null;
}

/** Чи є вже гравець з таким ніком (список гравців публічний). */
export async function playerByTelegram(telegram: string): Promise<Pick<Player, 'id' | 'full_name'> | null> {
  const { data } = await db().from('players').select('id, full_name').eq('telegram', telegram).maybeSingle();
  return (data as Pick<Player, 'id' | 'full_name'>) ?? null;
}

// ---------- Оплата Pro (monobank) ----------

export interface ProPlan {
  code: string;
  title: string;
  amount: number; // копійки
  currency: string;
  days: number;
}

export async function getProPlans(): Promise<ProPlan[]> {
  const { data, error } = await db().from('pro_plans').select('code, title, amount, currency, days').order('sort');
  fail(error);
  return (data ?? []) as ProPlan[];
}

export async function paymentsEnabled(): Promise<boolean> {
  const { data } = await db().rpc('payments_enabled');
  return data === true;
}

async function payments<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().functions.invoke('payments', { body });
  if (error) {
    let msg = 'Помилка оплати';
    try {
      const b = await (error as { context?: Response }).context?.json();
      if (b?.error) msg = b.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return data as T;
}

/** Створити рахунок і отримати посилання на сторінку оплати mono. */
export const startPayment = (plan: string) => payments<{ pageUrl: string; order: string }>({ action: 'create', plan });

export interface OrderStatus {
  id: string;
  plan: string;
  status: string;
  failure_reason: string | null;
  pro_until: string | null;
}
export const checkOrder = (order: string) => payments<OrderStatus>({ action: 'check', order });

export interface OrderEntry {
  id: string;
  telegram: string | null;
  display_name: string | null;
  plan: string;
  amount: number;
  currency: string;
  status: string;
  invoice_id: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export async function listOrders(): Promise<OrderEntry[]> {
  const { data, error } = await db().rpc('superadmin_list_orders', { p_limit: 50 });
  fail(error);
  return (data ?? []) as OrderEntry[];
}

export async function setPaymentsEnabled(enabled: boolean): Promise<boolean> {
  const { data, error } = await db().rpc('superadmin_set_payments', { p_enabled: enabled });
  fail(error);
  return data === true;
}

// ============ Аналітика (суперадмін) ============
export interface AnalyticsDay {
  d: string;
  visitors: number;
  users: number;
  views: number;
  votes: number;
  skills: number;
  comments: number;
  new_users: number;
}
export interface AnalyticsSummary {
  since: string;
  days: AnalyticsDay[];
  totals: { visitors: number; users: number; views: number; profiles: number; players: number; pro_active: number; admins: number };
  roles: Record<string, number> | null;
  pages: Array<{ route: string; views: number; visitors: number }> | null;
  actions: Array<{ name: string; events: number; visitors: number }> | null;
  funnel: { visitors: number; player: number; pro_page: number; pay_start: number; paid: number };
  pro_from: Array<{ from: string; clicks: number }> | null;
  top_players: Array<{ id: string; name: string; views: number; visitors: number }> | null;
  db_bytes: number;
}

export async function getAnalytics(days: number, internal: boolean): Promise<AnalyticsSummary> {
  const { data, error } = await db().rpc('analytics_summary', { p_days: days, p_internal: internal });
  if (error) throw new Error(error.message);
  return data as AnalyticsSummary;
}

// ============ Картка гравця (ідея 7) ============

/** Оригінал фото для картки (≥1000 px) — у приватне сховище; потім база ставить його в чергу на вирізання фону. */
export async function uploadCardSource(playerId: string, blob: Blob): Promise<void> {
  const { data } = await db().auth.getUser();
  if (!data.user) throw new Error('Потрібно увійти');
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${data.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db().storage.from('card-src').upload(path, blob, { contentType: blob.type || 'image/jpeg' });
  fail(error);
  const { error: e2 } = await db().rpc('set_photo_source', { p_player: playerId, p_path: path });
  fail(e2);
  // запустити вирізання одразу; якщо не вийде — його підбере запуск за розкладом
  await db().functions.invoke('cutout-dispatch', { body: {} }).catch(() => undefined);
}

export interface PlayerCardRow {
  player_id: string;
  category: number;
  overall: number;
  skills: Partial<Skills> | null;
  level_votes: number;
  skill_raters: number;
  surname: string;
  country: string;
  photo_url: string;
  photo_cutout: boolean;
  photo_x: number;
  photo_y: number;
  photo_scale: number;
  created_at: string;
  generated_at: string;
  updated_at: string;
}

/** Картка для показу — збережене фото й живі цифри (видно всім, хто бачить гравця). */
export async function getPlayerCard(playerId: string): Promise<PlayerCardRow | null> {
  const { data, error } = await db().rpc('player_card_live', { p_player: playerId });
  fail(error);
  return (data as PlayerCardRow) ?? null;
}

export interface CardPreview {
  level_votes: number;
  min_votes: number;
  confirmed: boolean;
  system: number | null;
  category: number | null;
  overall: number | null;
  skill_raters: number;
  min_skill_raters: number;
  skills: Partial<Skills> | null;
  surname: string;
  country: string;
  avatar_url: string;
  cutout_url: string | null;
  photo_status: 'ready' | 'pending' | 'failed';
  card: PlayerCardRow | null;
  unlimited: boolean;
  next_update_at: string | null;
}

/** Поточні цифри картки й стан фото (лише власник із Pro або суперадмін). */
export async function getCardPreview(playerId: string): Promise<CardPreview> {
  const { data, error } = await db().rpc('player_card_preview', { p_player: playerId });
  fail(error);
  return data as CardPreview;
}

export async function savePlayerCard(playerId: string, pos: { x: number; y: number; scale: number }): Promise<void> {
  const { error } = await db().rpc('save_player_card', { p_player: playerId, p_x: pos.x, p_y: pos.y, p_scale: pos.scale });
  fail(error);
}

// ============ Сповіщення в Telegram (ідея 4) ============

export interface NotifyPrefs {
  votes: boolean;
  card: boolean;
  level: boolean;
  /** нагадування про переоцінку (#11) */
  rerate: boolean;
  /** вимкнено командою /stop у боті або тут */
  stopped: boolean;
  /** Telegram не дає боту писати (заблоковано або не дозволено) */
  blocked: boolean;
  last_sent_at: string | null;
}

export async function getNotifyPrefs(): Promise<NotifyPrefs> {
  const { data, error } = await db().rpc('get_notify_prefs');
  fail(error);
  return data as NotifyPrefs;
}

export async function setNotifyPrefs(p: Pick<NotifyPrefs, 'votes' | 'card' | 'level' | 'stopped'>): Promise<void> {
  const { error } = await db().rpc('set_notify_prefs', { p_votes: p.votes, p_card: p.card, p_level: p.level, p_stopped: p.stopped });
  fail(error);
}

export async function setNotifyRerate(on: boolean): Promise<void> {
  const { error } = await db().rpc('set_notify_rerate', { p_on: on });
  fail(error);
}

export interface BotWebhookState {
  connected: boolean;
  current?: string;
  pending?: number;
  last_error?: string | null;
  message?: string | null;
  error?: string;
}

/** Суперадмін: перевірити (check) або підключити (setup) вебхук бота для /start і /stop. */
export async function botWebhook(action: 'check' | 'setup', force = false): Promise<BotWebhookState> {
  const { data, error } = await db().functions.invoke('bot-webhook', { body: { setup: true, check: action === 'check', force } });
  if (error) {
    let msg = 'Не вдалося звернутися до функції бота';
    try {
      msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg;
    } catch {
      /* залишаємо загальне повідомлення */
    }
    throw new Error(msg);
  }
  return data as BotWebhookState;
}

// ============ Перегляди профілю й «Популярні» (ідея 1) ============

export type PopularPeriod = 'week' | 'month';
export type PopularGender = 'all' | 'm' | 'f';
export type PopularLetter = 'D' | 'C' | 'B' | 'A';

export interface PopularEntry {
  letter: PopularLetter;
  place: 1 | 2 | 3;
  player_id: string;
  full_name: string;
  photo_url: string | null;
  system: number;
  views: number;
  /** місце за попередній період (null — тоді не був у топі) */
  prev_place: number | null;
}

export async function getPopular(period: PopularPeriod, gender: PopularGender): Promise<PopularEntry[]> {
  const { data, error } = await db().rpc('popular_players', { p_period: period, p_gender: gender });
  fail(error);
  return (data ?? []) as PopularEntry[];
}

/** Кубки біля імені (видно всім): топ-3 кожної букви за тиждень (усі статі). Кеш на 10 хв. */
export type PopularBadge = Pick<PopularEntry, 'letter' | 'place'>;
let badgesCache: { at: number; p: Promise<Map<string, PopularBadge>> } | null = null;
export function getPopularBadges(): Promise<Map<string, PopularBadge>> {
  if (!badgesCache || Date.now() - badgesCache.at > 10 * 60_000) {
    const p = Promise.resolve(db().rpc('popular_badges'))
      .then(({ data, error }) => {
        fail(error);
        const rows = (data ?? []) as (PopularBadge & { player_id: string })[];
        return new Map(rows.map((r) => [r.player_id, { letter: r.letter, place: r.place }]));
      })
      .catch(() => new Map<string, PopularBadge>());
    badgesCache = { at: Date.now(), p };
  }
  return badgesCache.p;
}

export type ProfileViews =
  | { pro: false; week: number }
  | { pro: true; week: number; prev_week: number; month: number; daily: { day: string; n: number }[] };

export async function getProfileViews(playerId: string): Promise<ProfileViews> {
  const { data, error } = await db().rpc('profile_views', { p_player: playerId });
  fail(error);
  return data as ProfileViews;
}

// ============ «Попросити оцінку» через бота (доробка ідеї 6) ============

export type BotInviteResult = { sent: true; card: boolean } | { sent: false; reason: 'blocked' | 'error'; message: string | null };

/** Бот надсилає власнику запрошення з кнопкою «Надіслати знайомому»; card — JPEG збереженої картки (якщо є). */
export async function botInvite(playerId: string, card: Blob | null): Promise<BotInviteResult> {
  let image: string | null = null;
  if (card) {
    const { data } = await db().auth.getUser();
    if (!data.user) throw new Error('Потрібно увійти');
    image = `${data.user.id}/${playerId}-${Date.now()}.jpg`;
    const { error } = await db().storage.from('card-share').upload(image, card, { contentType: 'image/jpeg' });
    fail(error);
  }
  const { data, error } = await db().functions.invoke('bot-webhook', { body: { invite: true, player_id: playerId, image } });
  if (error) {
    let msg = 'Не вдалося звернутися до бота';
    try {
      msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg;
    } catch {
      /* залишаємо загальне повідомлення */
    }
    throw new Error(msg);
  }
  return data as BotInviteResult;
}

// ============ Ручна заміна вирізаного фото (суперадмін) ============

export interface CutoutInfo {
  photo_url: string | null;
  cutout_url: string | null;
  /** вирізане фото зроблене з поточного фото профілю */
  current: boolean;
  /** чекає на автоматичне вирізання */
  pending: boolean;
  manual_at: string | null;
  error: string | null;
  updated_at: string | null;
}

export async function getCutoutInfo(playerId: string): Promise<CutoutInfo> {
  const { data, error } = await db().rpc('cutout_info', { p_player: playerId });
  fail(error);
  return data as CutoutInfo;
}

/** Кладе WebP у cutouts/<player_id>/…, підміняє вирізане фото в базі й видаляє попередній файл. */
export async function replaceCutout(playerId: string, webp: Blob): Promise<void> {
  const bucket = db().storage.from('cutouts');
  const path = `${playerId}/${crypto.randomUUID().replace(/-/g, '')}.webp`;
  const { error } = await bucket.upload(path, webp, { contentType: 'image/webp', cacheControl: '31536000' });
  fail(error);
  const url = bucket.getPublicUrl(path).data.publicUrl;
  const { data: old, error: e2 } = await db().rpc('cutout_set_manual', { p_player: playerId, p_url: url });
  if (e2) {
    await bucket.remove([path]).catch(() => undefined);
    fail(e2);
  }
  const marker = '/object/public/cutouts/';
  if (typeof old === 'string' && old.includes(marker)) await bucket.remove([old.split(marker)[1]]).catch(() => undefined);
}

// ============ Тренери й клуби (#12) ============

export interface Club {
  id: number;
  name: string;
  city: string;
  region: string | null;
}

export interface ClubWithCoaches extends Club {
  coaches: Array<{ player_id: string; full_name: string; telegram: string }>;
}

/** Суперадмін: довідник клубів разом із тренерами. */
export async function listClubs(): Promise<ClubWithCoaches[]> {
  const { data, error } = await db()
    .from('clubs')
    .select('id, name, city, region, coach_clubs(player_id, players(full_name, telegram))')
    .order('city')
    .order('name');
  fail(error);
  type Raw = Club & { coach_clubs: Array<{ player_id: string; players: { full_name: string; telegram: string } | null }> };
  return ((data ?? []) as unknown as Raw[]).map(({ coach_clubs, ...c }) => ({
    ...c,
    coaches: coach_clubs
      .filter((x) => x.players)
      .map((x) => ({ player_id: x.player_id, full_name: x.players!.full_name, telegram: x.players!.telegram }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'uk')),
  }));
}

/** Клуби тренера (видно всім, лише в профілі тренера). */
export async function getCoachClubs(playerId: string): Promise<Club[]> {
  const { data, error } = await db().from('coach_clubs').select('clubs(id, name, city, region)').eq('player_id', playerId);
  fail(error);
  return ((data ?? []) as unknown as Array<{ clubs: Club | null }>)
    .map((x) => x.clubs)
    .filter((c): c is Club => !!c)
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));
}

export async function addClub(name: string, city: string, region: string | null): Promise<void> {
  const { error } = await db().rpc('superadmin_add_club', { p_name: name, p_city: city, p_region: region });
  fail(error);
}

export async function updateClub(id: number, name: string, city: string, region: string | null): Promise<void> {
  const { error } = await db().rpc('superadmin_update_club', { p_id: id, p_name: name, p_city: city, p_region: region });
  fail(error);
}

export async function deleteClub(id: number): Promise<void> {
  const { error } = await db().rpc('superadmin_delete_club', { p_id: id });
  fail(error);
}

export async function addCoach(clubId: number, telegram: string): Promise<void> {
  const { error } = await db().rpc('superadmin_add_coach', { p_club: clubId, p_telegram: telegram });
  fail(error);
}

export async function removeCoach(clubId: number, playerId: string): Promise<void> {
  const { error } = await db().rpc('superadmin_remove_coach', { p_club: clubId, p_player: playerId });
  fail(error);
}

// ============ Бот у чатах (#10) ============

export interface BotChat {
  chat_id: string;
  title: string | null;
  type: string;
  added_at: string;
  removed: boolean;
  blocked: boolean;
  blocked_reason: string | null;
  members: number | null;
  /** команд /lvl, /check, /match за період */
  commands: number;
  /** різних людей за період */
  users: number;
  /** відкинуто лімітом за період */
  limits: number;
  last_at: string | null;
}

export interface BotStats {
  groups_active: number;
  groups_total: number;
  groups_new: number;
  groups_left: number;
  groups_blocked: number;
  /** груп, де за період користувалися ботом */
  groups_used: number;
  /** сума учасників груп, де зараз є бот */
  members_reach: number;
  users: number;
  users_private: number;
  commands: Array<{ cmd: string; chat: string | null; n: number; found: number }>;
  daily: Array<{ day: string; n: number }>;
  chats: BotChat[];
}

/** «Поділитися карткою» (#9): скільки поділилися й скільки прийшло за посиланнями з карток, по каналах. */
export interface CardShareStats {
  shares: number;
  visits: number;
  visitors: number;
  channels: { ch: string; shares: number; visits: number; visitors: number }[];
  formats: { format: string; shares: number }[];
}

export async function getCardShareStats(days: number, internal: boolean): Promise<CardShareStats> {
  const { data, error } = await db().rpc('card_share_stats', { p_days: days, p_internal: internal });
  fail(error);
  return data as CardShareStats;
}

export async function getBotStats(days: number): Promise<BotStats> {
  const { data, error } = await db().rpc('bot_stats', { p_days: days });
  fail(error);
  return data as BotStats;
}

/** Вивести бота з групи й заблокувати її: якщо бота додадуть знову, він одразу вийде. */
export async function botLeaveChat(chatId: string, reason: string): Promise<{ left: boolean; message: string | null }> {
  const { data, error } = await db().functions.invoke('bot-webhook', { body: { leave_chat: chatId, reason } });
  if (error) {
    let msg = 'Не вдалося звернутися до функції бота';
    try {
      msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg;
    } catch {
      /* залишаємо загальне повідомлення */
    }
    throw new Error(msg);
  }
  return data as { left: boolean; message: string | null };
}

/** Зняти блокування групи (бот повернеться, лише якщо його знову додадуть). */
export async function botUnblockChat(chatId: string): Promise<void> {
  const { error } = await db().rpc('bot_chat_unblock', { p_chat: chatId });
  fail(error);
}

