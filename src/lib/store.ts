// Единый интерфейс хранилища. Реализации: Supabase (боевой режим) и localStorage (демо).
import { IS_DEMO } from '../config';
import { getSupabase } from './supabase';
import { systemScore } from './score';
import { emptyStats, type Player, type PlayerInput, type PlayerRow, type PlayerStats } from './types';

export interface Store {
  listPlayers(): Promise<PlayerRow[]>;
  getPlayer(id: string): Promise<PlayerRow | null>;
  createPlayer(input: PlayerInput): Promise<Player>;
  updatePlayer(id: string, patch: Partial<PlayerInput>): Promise<Player>;
  uploadPhoto(blob: Blob): Promise<string>;
  /** level = null снимает свой голос. */
  castVote(playerId: string, level: number | null): Promise<void>;
}

// ---------- Анонимный ключ голосующего ----------
// На 1-м этапе регистрации нет: один браузер = один голос за игрока. На 2-м этапе ключом станет user id.

const VOTER_KEY = 'padel-lvl:voter-key';
const MY_VOTES = 'padel-lvl:my-votes';

export function voterKey(): string {
  let key = localStorage.getItem(VOTER_KEY);
  if (!key) {
    key = crypto.randomUUID().replace(/-/g, '');
    localStorage.setItem(VOTER_KEY, key);
  }
  return key;
}

export function myVote(playerId: string): number | null {
  const map = JSON.parse(localStorage.getItem(MY_VOTES) || '{}') as Record<string, number>;
  return map[playerId] ?? null;
}

function rememberVote(playerId: string, level: number | null) {
  const map = JSON.parse(localStorage.getItem(MY_VOTES) || '{}') as Record<string, number>;
  if (level == null) delete map[playerId];
  else map[playerId] = level;
  localStorage.setItem(MY_VOTES, JSON.stringify(map));
}

function toRow(player: Player, stats: PlayerStats | undefined): PlayerRow {
  const s = stats ?? emptyStats(player.id);
  return { ...player, stats: s, system: systemScore(s) };
}

// ---------- Supabase ----------

class SupabaseStore implements Store {
  private db = getSupabase();

  async listPlayers(): Promise<PlayerRow[]> {
    const [players, stats] = await Promise.all([
      this.db.from('players').select('*').order('full_name'),
      this.db.from('player_stats').select('*'),
    ]);
    if (players.error) throw players.error;
    if (stats.error) throw stats.error;
    const byId = new Map((stats.data as PlayerStats[]).map((s) => [s.player_id, normalizeStats(s)]));
    return (players.data as Player[]).map((p) => toRow(p, byId.get(p.id)));
  }

  async getPlayer(id: string): Promise<PlayerRow | null> {
    const [player, stats] = await Promise.all([
      this.db.from('players').select('*').eq('id', id).maybeSingle(),
      this.db.from('player_stats').select('*').eq('player_id', id).maybeSingle(),
    ]);
    if (player.error) throw player.error;
    if (!player.data) return null;
    return toRow(player.data as Player, stats.data ? normalizeStats(stats.data as PlayerStats) : undefined);
  }

  async createPlayer(input: PlayerInput): Promise<Player> {
    const { data, error } = await this.db.from('players').insert(input).select('*').single();
    if (error) throw humanizeError(error);
    return data as Player;
  }

  async updatePlayer(id: string, patch: Partial<PlayerInput>): Promise<Player> {
    const { data, error } = await this.db.from('players').update(patch).eq('id', id).select('*').single();
    if (error) throw humanizeError(error);
    return data as Player;
  }

  async uploadPhoto(blob: Blob): Promise<string> {
    const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
    const { error } = await this.db.storage.from('photos').upload(path, blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
    });
    if (error) throw error;
    return this.db.storage.from('photos').getPublicUrl(path).data.publicUrl;
  }

  async castVote(playerId: string, level: number | null): Promise<void> {
    const { error } = await this.db.rpc('cast_vote', {
      p_player: playerId,
      p_level: level,
      p_voter_key: voterKey(),
    });
    if (error) throw error;
    rememberVote(playerId, level);
  }
}

function normalizeStats(s: PlayerStats): PlayerStats {
  return {
    ...s,
    community_avg: s.community_avg == null ? null : Number(s.community_avg),
    admin_avg: s.admin_avg == null ? null : Number(s.admin_avg),
    distribution: s.distribution ?? Array(9).fill(0),
  };
}

function humanizeError(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('Игрок с таким Telegram уже есть в базе');
  if (error.code === '23514') return new Error('Проверьте поля: какое-то значение не прошло проверку');
  return new Error(error.message);
}

// ---------- Демо (localStorage) ----------

const DEMO_PLAYERS = 'padel-lvl:demo-players';
const DEMO_VOTES = 'padel-lvl:demo-votes';

interface DemoVote {
  player_id: string;
  voter_key: string;
  level: number;
}

class LocalStore implements Store {
  private players(): Player[] {
    return JSON.parse(localStorage.getItem(DEMO_PLAYERS) || '[]');
  }
  private savePlayers(list: Player[]) {
    localStorage.setItem(DEMO_PLAYERS, JSON.stringify(list));
  }
  private votes(): DemoVote[] {
    return JSON.parse(localStorage.getItem(DEMO_VOTES) || '[]');
  }

  private stats(playerId: string): PlayerStats {
    const votes = this.votes().filter((v) => v.player_id === playerId);
    const s = emptyStats(playerId);
    for (const v of votes) s.distribution[v.level - 1]++;
    s.votes_count = s.community_count = votes.length;
    s.community_avg = votes.length ? votes.reduce((a, v) => a + v.level, 0) / votes.length : null;
    return s;
  }

  async listPlayers(): Promise<PlayerRow[]> {
    return this.players()
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'))
      .map((p) => toRow(p, this.stats(p.id)));
  }

  async getPlayer(id: string): Promise<PlayerRow | null> {
    const p = this.players().find((x) => x.id === id);
    return p ? toRow(p, this.stats(id)) : null;
  }

  async createPlayer(input: PlayerInput): Promise<Player> {
    const list = this.players();
    if (input.telegram && list.some((p) => p.telegram === input.telegram)) {
      throw new Error('Игрок с таким Telegram уже есть в базе');
    }
    const now = new Date().toISOString();
    const player: Player = { ...input, id: crypto.randomUUID(), created_at: now, updated_at: now };
    list.push(player);
    this.savePlayers(list);
    return player;
  }

  async updatePlayer(id: string, patch: Partial<PlayerInput>): Promise<Player> {
    const list = this.players();
    const i = list.findIndex((p) => p.id === id);
    if (i < 0) throw new Error('Игрок не найден');
    if (patch.telegram && list.some((p) => p.id !== id && p.telegram === patch.telegram)) {
      throw new Error('Игрок с таким Telegram уже есть в базе');
    }
    list[i] = { ...list[i], ...patch, updated_at: new Date().toISOString() };
    this.savePlayers(list);
    return list[i];
  }

  async uploadPhoto(blob: Blob): Promise<string> {
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  async castVote(playerId: string, level: number | null): Promise<void> {
    const key = voterKey();
    const votes = this.votes().filter((v) => !(v.player_id === playerId && v.voter_key === key));
    if (level != null) votes.push({ player_id: playerId, voter_key: key, level });
    localStorage.setItem(DEMO_VOTES, JSON.stringify(votes));
    rememberVote(playerId, level);
  }
}

export const store: Store = IS_DEMO ? new LocalStore() : new SupabaseStore();
