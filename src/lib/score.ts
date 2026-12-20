import type { PlayerStats } from './types';

/**
 * Як система рахує підсумковий рівень.
 *
 * Беремо лише думки інших людей: спільноту й (з 2-го етапу) підтверджених адміністраторів.
 * Самооцінка показується окремо й до підсумку не входить, інакше гравець міг би «підтягнути» себе сам.
 * Зовнішні рейтинги (Rankedin, УПФ, Racket ID…) теж не входять: у них різні шкали.
 *
 * Підсумок = зважене середнє: голос адміністратора важить ADMIN_WEIGHT голосів спільноти.
 */
export const SCORE_CONFIG = {
  COMMUNITY_WEIGHT: 1,
  ADMIN_WEIGHT: 2,
  /** Нижче цього числа голосів показуємо позначку «мало оцінок». */
  MIN_CONFIDENT_VOTES: 3,
};

/**
 * Місце в рейтингу й середнє категорії (ідеї 2, 3) показуємо, лише коли в групі стільки гравців;
 * інакше — пояснення «замало даних».
 */
export const RANK_MIN_GROUP = 3;

export function systemScore(stats: PlayerStats): number | null {
  const { COMMUNITY_WEIGHT, ADMIN_WEIGHT } = SCORE_CONFIG;
  let sum = 0;
  let weight = 0;
  if (stats.community_avg != null && stats.community_count > 0) {
    sum += stats.community_avg * stats.community_count * COMMUNITY_WEIGHT;
    weight += stats.community_count * COMMUNITY_WEIGHT;
  }
  if (stats.admin_avg != null && stats.admin_count > 0) {
    sum += stats.admin_avg * stats.admin_count * ADMIN_WEIGHT;
    weight += stats.admin_count * ADMIN_WEIGHT;
  }
  return weight > 0 ? sum / weight : null;
}

export function isConfident(stats: PlayerStats): boolean {
  return stats.votes_count >= SCORE_CONFIG.MIN_CONFIDENT_VOTES;
}

/** На скільки рівнів самооцінка має розійтися із системою, щоб з'явилася помаранчева позначка. */
export const MISMATCH_LEVELS = 2;

export interface SelfMismatch {
  self: number;
  /** Рівень системи, округлений до категорії. */
  system: number;
}

/**
 * Помаранчева позначка системи: самооцінка відрізняється від рівня системи на 2 категорії й більше
 * (самооцінка C, система D+ або B-). Рахується, лише коли оцінок достатньо.
 */
export function selfMismatch(selfLevel: number | null, system: number | null, stats: PlayerStats): SelfMismatch | null {
  if (selfLevel == null || system == null || !isConfident(stats)) return null;
  const sys = Math.round(system);
  return Math.abs(selfLevel - sys) >= MISMATCH_LEVELS ? { self: selfLevel, system: sys } : null;
}
