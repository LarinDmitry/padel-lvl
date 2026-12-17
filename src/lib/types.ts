export type Gender = 'm' | 'f';

export interface Player {
  id: string;
  full_name: string;
  /** Telegram username без @, в нижнем регистре. */
  telegram: string | null;
  photo_url: string;
  city: string | null;
  gender: Gender | null;
  /** Самооценка игрока, индекс уровня (см. levels.ts). */
  self_level: number | null;

  // Rankedin (подтягивается автоматически)
  rankedin_id: string | null;
  rankedin_player_id: number | null;
  rankedin_skill: number | null;
  rankedin_fed_skill: number | null;
  rankedin_fed_name: string | null;

  // Рейтинг УПФ (из Rankedin, организация 3551)
  upf_points: number | null;
  upf_place: number | null;
  upf_category: string | null;

  // Ручной ввод (у сервисов нет открытого API)
  racketid_rating: number | null;
  pado_elo: number | null;
  pado_level: number | null;

  // DropBall: ссылка на профиль; рейтинг через прокси или вручную
  dropball_url: string | null;
  dropball_rating: number | null;
  dropball_level: string | null;

  ext_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export type PlayerInput = Omit<Player, 'id' | 'created_at' | 'updated_at'>;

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

export interface PlayerRow extends Player {
  stats: PlayerStats;
  /** Итоговая оценка системы (дробный индекс уровня) или null, если оценок нет. */
  system: number | null;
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

export function emptyPlayerInput(): PlayerInput {
  return {
    full_name: '',
    telegram: null,
    photo_url: '',
    city: null,
    gender: null,
    self_level: null,
    rankedin_id: null,
    rankedin_player_id: null,
    rankedin_skill: null,
    rankedin_fed_skill: null,
    rankedin_fed_name: null,
    upf_points: null,
    upf_place: null,
    upf_category: null,
    racketid_rating: null,
    pado_elo: null,
    pado_level: null,
    dropball_url: null,
    dropball_rating: null,
    dropball_level: null,
    ext_updated_at: null,
  };
}
