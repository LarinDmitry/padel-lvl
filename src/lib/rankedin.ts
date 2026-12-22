// Публічний API Rankedin: пошук гравця для прив'язки профілю (CORS відкритий, ключ не потрібен).
// Самі рейтинги й очки УПФ сервер підтягує функцією sync-player.

const API = 'https://api.rankedin.com/v1';

export interface RankedinCandidate {
  rankedinId: string;
  name: string;
  info: string;
  country: string | null;
}

export async function searchRankedin(term: string): Promise<RankedinCandidate[]> {
  const q = term.trim();
  if (q.length < 2) return [];
  const res = await fetch(`${API}/search/GlobalSearchAsync?term=${encodeURIComponent(q)}&language=en`);
  if (!res.ok) throw new Error(`Rankedin відповів ${res.status}`);
  const data = (await res.json()) as {
    Participants?: Array<{ RankedinId: string | null; Name: string; PlayerInfo: string | null; CountryFlag: string | null; SearchResultType: string }>;
  };
  return (data.Participants ?? [])
    .filter((p) => p.SearchResultType === 'player' && p.RankedinId)
    .map((p) => ({ rankedinId: p.RankedinId as string, name: p.Name, info: (p.PlayerInfo ?? '').trim(), country: p.CountryFlag }));
}

export function rankedinProfileUrl(rankedinId: string): string {
  return `https://www.rankedin.com/en/player/${rankedinId}`;
}

/** Дістає R000123456 з посилання на профіль або з «голого» ID. */
export function parseRankedinId(input: string): string | null {
  // рівно 6–12 цифр: довший ID не обрізаємо до чужого (PROFILE-NEW-09)
  const m = input.trim().match(/R\d{6,12}(?!\d)/i);
  return m ? m[0].toUpperCase() : null;
}

export function upfCategoryLabel(category: string | null): string {
  if (!category) return '';
  if (/-Main$/.test(category)) return 'Основна';
  const over = category.match(/Over (\d+)/);
  if (over) return `${over[1]}+`;
  const under = category.match(/Under (\d+)/);
  if (under) return `до ${under[1]}`;
  return category;
}
