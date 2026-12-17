import type { PlayerStats } from './types';

/**
 * Как система считает итоговый уровень.
 *
 * Берём только мнения других людей: сообщество и (со 2-го этапа) подтверждённых администраторов.
 * Самооценка показывается отдельно и в итог не входит, иначе игрок мог бы «подтянуть» себя сам.
 * Внешние рейтинги (Rankedin, УПФ, Racket ID…) тоже не входят: у них разные шкалы.
 *
 * Итог = взвешенное среднее: голос администратора весит ADMIN_WEIGHT голосов сообщества.
 */
export const SCORE_CONFIG = {
  COMMUNITY_WEIGHT: 1,
  ADMIN_WEIGHT: 2,
  /** Ниже этого числа голосов показываем пометку «мало оценок». */
  MIN_CONFIDENT_VOTES: 3,
};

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
