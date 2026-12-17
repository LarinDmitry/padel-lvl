// Обновление внешних рейтингов игрока. Источники опрашиваются независимо:
// ошибка одного не мешает остальным.
import { fetchDropball } from './dropball';
import { fetchRankedinProfile, fetchRankedinRatings, fetchUpfEntry } from './rankedin';
import type { Player, PlayerInput } from './types';
import { IS_DEMO } from '../config';

export interface SyncResult {
  patch: Partial<PlayerInput>;
  errors: string[];
}

export async function syncExternal(player: Pick<Player, 'rankedin_id' | 'rankedin_player_id' | 'dropball_url'>): Promise<SyncResult> {
  const patch: Partial<PlayerInput> = {};
  const errors: string[] = [];

  if (player.rankedin_id) {
    try {
      const playerId = player.rankedin_player_id ?? (await fetchRankedinProfile(player.rankedin_id)).playerId;
      patch.rankedin_player_id = playerId;
      const [ratings, upf] = await Promise.all([
        fetchRankedinRatings(playerId),
        fetchUpfEntry(player.rankedin_id).catch((e) => {
          errors.push(`УПФ: ${(e as Error).message}`);
          return undefined;
        }),
      ]);
      patch.rankedin_skill = ratings.skill;
      patch.rankedin_fed_skill = ratings.fedSkill;
      patch.rankedin_fed_name = ratings.fedName;
      if (upf !== undefined) {
        patch.upf_points = upf?.points ?? null;
        patch.upf_place = upf?.place ?? null;
        patch.upf_category = upf?.category ?? null;
      }
    } catch (e) {
      errors.push(`Rankedin: ${(e as Error).message}`);
    }
  }

  if (player.dropball_url && !IS_DEMO) {
    try {
      const d = await fetchDropball(player.dropball_url);
      if (d.rating != null) patch.dropball_rating = d.rating;
      if (d.level != null) patch.dropball_level = d.level;
    } catch {
      errors.push('DropBall: прокси недоступен, рейтинг можно ввести вручную');
    }
  }

  if (Object.keys(patch).length) patch.ext_updated_at = new Date().toISOString();
  return { patch, errors };
}
