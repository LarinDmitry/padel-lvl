// Оновлення зовнішніх рейтингів гравця на сервері (дані Pro закриті від клієнта).
// Джерела: Rankedin (Skill Rating Padel + рейтинг федерації), рейтинг УПФ (Rankedin, організація 3551),
// DropBall (публічна сторінка гравця). Викликати може будь-який користувач, що увійшов; не частіше разу на 5 хвилин.
// Verify JWT вимкнено: користувач перевіряється вручну за заголовком Authorization.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const RI = 'https://api.rankedin.com/v1';
const UPF_ORG = 3551;
const UA = 'Mozilla/5.0 (compatible; PadelLvlBot/1.0)';

async function ri<T>(path: string): Promise<T> {
  const res = await fetch(`${RI}${path}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Rankedin ${res.status}`);
  return (await res.json()) as T;
}

async function rankedin(rankedinId: string) {
  const profile = await ri<{ Header: { PlayerId: number; FirstName: string; LastName: string } }>(
    `/player/playerprofileinfoasync?rankedinId=${encodeURIComponent(rankedinId)}&language=en`,
  );
  const playerId = profile.Header.PlayerId;
  const name = `${profile.Header.FirstName} ${profile.Header.LastName}`.trim();
  const ratings = await ri<Array<{ Name: string; RatingValue: number; OrganisationId: number }>>(
    `/rating/GetPlayerRatingAsync?id=${playerId}`,
  );
  const padel = ratings.filter((r) => /padel/i.test(r.Name));
  const global = padel.find((r) => r.OrganisationId === 0);
  const orgs = padel.filter((r) => r.OrganisationId !== 0);
  const fed = orgs.find((r) => r.OrganisationId === UPF_ORG) ?? orgs[0];

  const rankings = await ri<Array<{ id: number; hasCurrentEntries: boolean }>>(
    `/Organization/GetOrganisationRankingsAsync?organisationId=${UPF_ORG}`,
  );
  const current = rankings.find((r) => r.hasCurrentEntries) ?? rankings[0];
  let upf: { points: number; place: number; category: string } | null = null;
  if (current) {
    for (const [type, age] of [[3, 82], [4, 83]]) {
      const t = await ri<{ Payload: Array<{ RankedinId: string; Standing: number; PlayerAgeGroup: string; ParticipantPoints: { Points: number } }> }>(
        `/Ranking/GetRankingsAsync?rankingId=${current.id}&rankingType=${type}&ageGroup=${age}&weekFromNow=0&language=en&skip=0&take=5000`,
      ).catch(() => ({ Payload: [] }));
      const row = t.Payload.find((r) => r.RankedinId === rankedinId);
      if (row) {
        upf = { points: row.ParticipantPoints?.Points ?? 0, place: row.Standing, category: row.PlayerAgeGroup };
        break;
      }
    }
  }
  const r2 = (n: number | undefined) => (n == null ? null : Math.round(n * 100) / 100);
  return {
    rankedin_player_id: playerId,
    rankedin_name: name,
    rankedin_skill: r2(global?.RatingValue),
    rankedin_fed_skill: r2(fed?.RatingValue),
    rankedin_fed_name: fed ? fed.Name.replace(/\s+/g, ' ').trim() : null,
    upf_points: upf?.points ?? null,
    upf_place: upf?.place ?? null,
    upf_category: upf?.category ?? null,
  };
}

async function dropball(url: string) {
  if (!/^https:\/\/dropball\.app\/player\/[A-Za-z0-9._-]+$/.test(url)) throw new Error('bad dropball url');
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`DropBall ${res.status}`);
  const html = await res.text();
  const rating =
    html.match(/share-player__rating-value">([\d.,]+)</)?.[1] ?? html.match(/рейтинг\s+([\d.,]+)\s+у DropBall/)?.[1] ?? null;
  return { dropball_rating: rating ? Number(rating.replace(',', '.')) : null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: userData } = await admin.auth.getUser(token);
    if (!userData?.user) return json({ error: 'Потрібно увійти' }, 401);

    const { player_id, force } = (await req.json()) as { player_id?: string; force?: boolean };
    if (!player_id) return json({ error: 'player_id required' }, 400);

    const { data: row } = await admin.from('player_pro').select('*').eq('player_id', player_id).maybeSingle();
    if (!row) return json({ ok: true, skipped: 'no links' });
    // не частіше разу на 5 хвилин (бережемо Rankedin і DropBall). Оновити позачергово (force) можуть адміни,
    // а будь-хто — лише щойно змінене посилання, по якому даних ще немає (DEADCODE-10)
    const fresh = row.ext_updated_at && Date.now() - new Date(row.ext_updated_at).getTime() < 5 * 60 * 1000;
    if (fresh) {
      const { data: me } = await admin.from('profiles').select('is_admin, is_superadmin').eq('id', userData.user.id).maybeSingle();
      const newLink = (row.rankedin_id && !row.rankedin_name) || (row.dropball_url && row.dropball_rating == null);
      if (!force || !(me?.is_admin || me?.is_superadmin || newLink)) return json({ ok: true, skipped: 'fresh' });
    }

    const patch: Record<string, unknown> = {};
    const errors: string[] = [];
    if (row.rankedin_id) {
      try {
        Object.assign(patch, await rankedin(row.rankedin_id));
      } catch (e) {
        errors.push(`Rankedin: ${(e as Error).message}`);
      }
    }
    if (row.dropball_url) {
      try {
        Object.assign(patch, await dropball(row.dropball_url));
      } catch (e) {
        errors.push(`DropBall: ${(e as Error).message}`);
      }
    }
    patch.ext_updated_at = new Date().toISOString();
    const { error } = await admin.from('player_pro').update(patch).eq('player_id', player_id);
    if (error) throw error;
    return json({ ok: true, errors });
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
