// Все обращения к Supabase. Права проверяет база (RLS и security definer функции),
// поэтому клиент просто вызывает нужное и показывает понятную ошибку.
import { getSupabase } from './supabase';
import { selfMismatch, systemScore } from './score';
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

function fail(error: { code?: string; message: string } | null): void {
  if (!error) return;
  if (error.code === '23505') throw new Error('Гравець з таким Telegram уже є в базі');
  if (error.code === '23514') throw new Error('Перевірте поля: якесь значення не пройшло перевірку');
  if (error.code === '42501') throw new Error('Недостатньо прав для цієї дії');
  throw new Error(error.message);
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

/** Список игроков. Pro-данные приходят только тем, кому их можно видеть (иначе пустая выборка). */
function badgeIndex(data: unknown): Map<string, PlayerBadges> {
  return new Map(
    ((data ?? []) as Array<PlayerBadges & { player_id: string }>).map((b) => [b.player_id, { is_admin: b.is_admin, is_pro: b.is_pro }]),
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

export async function getPlayer(id: string): Promise<PlayerRow | null> {
  const [player, stats, flags, sources, badge, pro] = await Promise.all([
    db().from('players').select('*').eq('id', id).maybeSingle(),
    db().from('player_stats').select('*').eq('player_id', id).maybeSingle(),
    db().from('player_flags_public').select('*').eq('player_id', id),
    db().from('player_sources').select('*').eq('player_id', id).maybeSingle(),
    db().from('player_badges').select('*').eq('player_id', id).maybeSingle(),
    db().from('player_pro').select('*').eq('player_id', id).maybeSingle(),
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
  return { ...row, badges: { is_admin: !!b?.is_admin, is_pro: !!b?.is_pro } };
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

/** Просит сервер подтянуть Rankedin, УПФ и DropBall. */
export async function syncPlayer(playerId: string, force = false): Promise<string[]> {
  const { data, error } = await db().functions.invoke('sync-player', { body: { player_id: playerId, force } });
  if (error) throw new Error('Не вдалося оновити рейтинги');
  return (data?.errors as string[]) ?? [];
}

export async function uploadPhoto(blob: Blob): Promise<string> {
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
  const { error } = await db().storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  fail(error);
  return db().storage.from('photos').getPublicUrl(path).data.publicUrl;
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

// ---------- Голоса ----------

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

// ---------- Отметки администраторов ----------

export async function addFlag(playerId: string, direction: 'under' | 'over') {
  const { error } = await db().rpc('add_flag', { p_player: playerId, p_direction: direction });
  fail(error);
}

export async function removeMyFlag(playerId: string) {
  const { error } = await db().rpc('remove_my_flag', { p_player: playerId });
  fail(error);
}

// ---------- Профиль, подписка, админка ----------

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await db().from('profiles').select('*').eq('id', userId).maybeSingle();
  fail(error);
  return (data as Profile) ?? null;
}

export async function activateTestPro(): Promise<void> {
  const { error } = await db().rpc('activate_test_pro');
  fail(error);
}

export interface AdminEntry {
  telegram: string;
  display_name: string | null;
  player_id: string | null;
  is_superadmin: boolean;
  /** Уже входил на сайт (иначе права включатся при первом входе). */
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
  source: 'payment' | 'promo' | 'test';
  starts_at: string;
  ends_at: string;
  note: string | null;
}

/** Активные подписки Pro (для суперадмина). */
export async function listPro(): Promise<ProEntry[]> {
  const { data, error } = await db().rpc('superadmin_list_pro');
  fail(error);
  return (data ?? []) as ProEntry[];
}

/** Бесплатный Pro (промо) по Telegram-нику; продлевает текущую подписку. */
export async function grantPro(telegram: string, days: number, note: string): Promise<void> {
  const { error } = await db().rpc('superadmin_grant_pro', { p_telegram: telegram, p_days: days, p_note: note });
  fail(error);
}

export async function revokePro(subscriptionId: number): Promise<void> {
  const { error } = await db().rpc('superadmin_revoke_pro', { p_subscription: subscriptionId });
  fail(error);
}
