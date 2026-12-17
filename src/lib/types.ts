export type Gender = 'm' | 'f';

/** Открытые данные игрока: видят все. */
export interface Player {
  id: string;
  full_name: string;
  /** Telegram username без @, в нижнем регистре. */
  telegram: string;
  photo_url: string;
  city: string | null;
  gender: Gender | null;
  /** Самооценка (индекс уровня, см. levels.ts). Ставит только сам игрок. */
  self_level: number | null;
  owner_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type PlayerInput = Pick<Player, 'full_name' | 'telegram' | 'photo_url' | 'city' | 'gender' | 'self_level'>;

/** Данные Pro: внешние рейтинги и голос. Сервер отдаёт их только Pro, админам и самому игроку. */
export interface PlayerPro {
  player_id: string;
  rankedin_id: string | null;
  rankedin_name: string | null;
  rankedin_player_id: number | null;
  rankedin_skill: number | null;
  rankedin_fed_skill: number | null;
  rankedin_fed_name: string | null;
  upf_points: number | null;
  upf_place: number | null;
  upf_category: string | null;
  racketid_rating: number | null;
  pado_elo: number | null;
  dropball_url: string | null;
  dropball_rating: number | null;
  voice_path: string | null;
  ext_updated_at: string | null;
}

export interface PlayerLinks {
  rankedin_id: string | null;
  dropball_url: string | null;
  racketid_rating: number | null;
  pado_elo: number | null;
}

/** Какие источники привязаны (без значений) — видно всем. */
export interface PlayerSources {
  player_id: string;
  has_rankedin: boolean;
  has_upf: boolean;
  has_racketid: boolean;
  has_pado: boolean;
  has_dropball: boolean;
  has_voice: boolean;
}

export interface PlayerStats {
  player_id: string;
  votes_count: number;
  community_count: number;
  admin_count: number;
  community_avg: number | null;
  admin_avg: number | null;
  /** Количество голосов по уровням 1..9 (индекс 0 = уровень 1). */
  distribution: number[];
}

/** Сводная отметка администраторов по одному направлению (без имён). */
export interface PlayerFlag {
  player_id: string;
  direction: 'under' | 'over';
  /** Сколько администраторов поставили отметку. */
  admins: number;
  first_at: string;
  last_at: string;
  /** 1–2 администратора — yellow, от 3 — red. */
  severity: 'yellow' | 'red';
  /** Текущий администратор тоже поставил эту отметку. */
  mine: boolean;
}

export interface Voter {
  voter_name: string;
  voter_telegram: string;
  voter_player_id: string | null;
  level: number;
  is_admin: boolean;
  updated_at: string;
}

export interface Profile {
  id: string;
  telegram_id: number;
  telegram: string;
  display_name: string;
  pro_until: string | null;
  is_admin: boolean;
  /** Владелец проекта: назначает администраторов. */
  is_superadmin: boolean;
  /** Тестовый аккаунт. */
  is_test: boolean;
  created_at: string;
}

export interface PlayerRow extends Player {
  stats: PlayerStats;
  /** Итоговая оценка системы (дробный индекс уровня) или null. */
  system: number | null;
  flags: PlayerFlag[];
  sources: PlayerSources | null;
  pro: PlayerPro | null;
  /** Значки владельца профиля: администратор и/или действующий Pro. */
  badges: PlayerBadges;
  /** Самооценка сильно расходится с системой (оранжевая отметка, видна всем). */
  mismatch: { self: number; system: number } | null;
}

export interface PlayerBadges {
  is_admin: boolean;
  is_pro: boolean;
}

export function emptyStats(playerId: string): PlayerStats {
  return {
    player_id: playerId,
    votes_count: 0,
    community_count: 0,
    admin_count: 0,
    community_avg: null,
    admin_avg: null,
    distribution: Array(9).fill(0),
  };
}

export function isProActive(p: Profile | null): boolean {
  if (!p) return false;
  // Pro — только действующая подписка; администраторство Pro не даёт.
  return p.pro_until != null && new Date(p.pro_until) > new Date();
}
