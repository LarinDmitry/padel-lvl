export type Gender = 'm' | 'f';

/** Відкриті дані гравця: бачать усі. */
export interface Player {
  id: string;
  full_name: string;
  /** Telegram username без @, у нижньому регістрі. */
  telegram: string;
  photo_url: string;
  city: string | null;
  gender: Gender | null;
  /** Самооцінка (індекс рівня, див. levels.ts). Ставить лише сам гравець. */
  self_level: number | null;
  /** Країна (ISO 3166-1, дві літери) — прапор на картці гравця. */
  country: string;
  owner_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type PlayerInput = Pick<Player, 'full_name' | 'telegram' | 'photo_url' | 'city' | 'gender' | 'self_level' | 'country'>;

/** Дані Pro: зовнішні рейтинги й голос. Сервер віддає їх лише Pro, адмінам і самому гравцю. */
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

/** Які джерела прив'язано (без значень) — видно всім. */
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
  /** Кількість голосів за рівнями 1..9 (індекс 0 = рівень 1). */
  distribution: number[];
}

/** Зведена позначка адміністраторів за одним напрямком (без імен). */
export interface PlayerFlag {
  player_id: string;
  direction: 'under' | 'over';
  /** Скільки адміністраторів поставили позначку. */
  admins: number;
  first_at: string;
  last_at: string;
  /** 1–2 адміністратори — yellow, від 3 — red. */
  severity: 'yellow' | 'red';
  /** Поточний адміністратор теж поставив цю позначку. */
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
  /** Власник проєкту: призначає адміністраторів. */
  is_superadmin: boolean;
  /** Тестовий акаунт. */
  is_test: boolean;
  created_at: string;
}

export interface PlayerRow extends Player {
  stats: PlayerStats;
  /** Підсумкова оцінка системи (дробовий індекс рівня) або null. */
  system: number | null;
  flags: PlayerFlag[];
  sources: PlayerSources | null;
  pro: PlayerPro | null;
  /** Значки власника профілю: адміністратор і/або чинний Pro. */
  badges: PlayerBadges;
  /** Самооцінка сильно розходиться із системою (помаранчева позначка, видно всім). */
  mismatch: { self: number; system: number } | null;
}

export interface PlayerBadges {
  is_admin: boolean;
  is_pro: boolean;
  /** Тренер (#12): плашку й клуби призначає суперадмін. */
  is_coach?: boolean;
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
  // Pro — лише чинна підписка; адміністраторство Pro не дає.
  return p.pro_until != null && new Date(p.pro_until) > new Date();
}
