// Публичный API Rankedin (тот же, что использует их сайт). Ключ не нужен, CORS открыт,
// поэтому запросы идут прямо из браузера.
import { UPF_ORGANISATION_ID } from '../config';

const API = 'https://api.rankedin.com/v1';

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`Rankedin ответил ${res.status}`);
  return (await res.json()) as T;
}

export interface RankedinCandidate {
  rankedinId: string;
  name: string;
  info: string;
  country: string | null;
}

export async function searchRankedin(term: string): Promise<RankedinCandidate[]> {
  const q = term.trim();
  if (q.length < 2) return [];
  const data = await getJson<{
    Participants?: Array<{
      RankedinId: string | null;
      Name: string;
      PlayerInfo: string | null;
      CountryFlag: string | null;
      SearchResultType: string;
    }>;
  }>(`/search/GlobalSearchAsync?term=${encodeURIComponent(q)}&language=en`);
  return (data.Participants ?? [])
    .filter((p) => p.SearchResultType === 'player' && p.RankedinId)
    .map((p) => ({
      rankedinId: p.RankedinId as string,
      name: p.Name,
      info: (p.PlayerInfo ?? '').trim(),
      country: p.CountryFlag,
    }));
}

export function rankedinProfileUrl(rankedinId: string): string {
  return `https://www.rankedin.com/en/player/${rankedinId}`;
}

/** Достаёт R000123456 из ссылки на профиль или из «голого» ID. */
export function parseRankedinId(input: string): string | null {
  const m = input.trim().match(/R\d{6,12}/i);
  return m ? m[0].toUpperCase() : null;
}

interface RankedinProfile {
  playerId: number;
  name: string;
  imageUrl: string | null;
}

export async function fetchRankedinProfile(rankedinId: string): Promise<RankedinProfile> {
  const data = await getJson<{
    Header: { PlayerId: number; FirstName: string; LastName: string; ImageOriginalUrl: string | null; ImageId: number };
  }>(`/player/playerprofileinfoasync?rankedinId=${encodeURIComponent(rankedinId)}&language=en`);
  return {
    playerId: data.Header.PlayerId,
    name: `${data.Header.FirstName} ${data.Header.LastName}`.trim(),
    imageUrl: data.Header.ImageId ? data.Header.ImageOriginalUrl : null,
  };
}

interface RankedinRating {
  Name: string;
  RatingValue: number;
  IsLastUpdated: boolean;
  OrganisationId: number;
}

export interface RankedinRatings {
  /** Глобальный «Skill Rating Padel». */
  skill: number | null;
  /** Рейтинг падел-федерации/организации (например, «MD Ukrainian Padel Federation Skill»). */
  fedSkill: number | null;
  fedName: string | null;
}

export async function fetchRankedinRatings(playerId: number): Promise<RankedinRatings> {
  const list = await getJson<RankedinRating[]>(`/rating/GetPlayerRatingAsync?id=${playerId}`);
  const padel = list.filter((r) => /padel/i.test(r.Name));
  const global = padel.find((r) => r.OrganisationId === 0) ?? null;
  const orgs = padel.filter((r) => r.OrganisationId !== 0);
  const fed = orgs.find((r) => r.OrganisationId === UPF_ORGANISATION_ID) ?? orgs[0] ?? null;
  return {
    skill: global ? round2(global.RatingValue) : null,
    fedSkill: fed ? round2(fed.RatingValue) : null,
    fedName: fed ? fed.Name.replace(/\s+/g, ' ').trim() : null,
  };
}

// ---------- Рейтинг УПФ ----------

export interface UpfEntry {
  points: number;
  place: number;
  category: string;
}

let upfCache: { at: number; byId: Map<string, UpfEntry> } | null = null;
const UPF_TTL_MS = 30 * 60 * 1000;

interface RankingRow {
  RankedinId: string;
  Standing: number;
  PlayerAgeGroup: string;
  ParticipantPoints: { Points: number };
}

/** Загружает текущий рейтинг УПФ (мужчины + женщины) один раз за сессию. */
async function loadUpfTable(): Promise<Map<string, UpfEntry>> {
  if (upfCache && Date.now() - upfCache.at < UPF_TTL_MS) return upfCache.byId;
  const rankings = await getJson<Array<{ id: number; hasCurrentEntries: boolean }>>(
    `/Organization/GetOrganisationRankingsAsync?organisationId=${UPF_ORGANISATION_ID}`,
  );
  const current = rankings.find((r) => r.hasCurrentEntries) ?? rankings[0];
  if (!current) throw new Error('У УПФ нет активного рейтинга в Rankedin');
  // rankingType 3 / ageGroup 82 — мужской парный, 4 / 83 — женский.
  const tables = await Promise.all(
    [
      [3, 82],
      [4, 83],
    ].map(([type, age]) =>
      getJson<{ Payload: RankingRow[] }>(
        `/Ranking/GetRankingsAsync?rankingId=${current.id}&rankingType=${type}&ageGroup=${age}&weekFromNow=0&language=en&skip=0&take=5000`,
      ).catch(() => ({ Payload: [] as RankingRow[] })),
    ),
  );
  const byId = new Map<string, UpfEntry>();
  for (const t of tables) {
    for (const row of t.Payload) {
      if (!row.RankedinId || byId.has(row.RankedinId)) continue;
      byId.set(row.RankedinId, {
        points: row.ParticipantPoints?.Points ?? 0,
        place: row.Standing,
        category: row.PlayerAgeGroup,
      });
    }
  }
  upfCache = { at: Date.now(), byId };
  return byId;
}

export async function fetchUpfEntry(rankedinId: string): Promise<UpfEntry | null> {
  const table = await loadUpfTable();
  return table.get(rankedinId) ?? null;
}

const AGE_GROUP_RU: Record<string, string> = {
  'Men-Main': 'Основная',
  'Women-Main': 'Основная',
};

export function upfCategoryLabel(category: string | null): string {
  if (!category) return '';
  if (AGE_GROUP_RU[category]) return AGE_GROUP_RU[category];
  const over = category.match(/Over (\d+)/);
  if (over) return `${over[1]}+`;
  const under = category.match(/Under (\d+)/);
  if (under) return `до ${under[1]}`;
  return category;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
