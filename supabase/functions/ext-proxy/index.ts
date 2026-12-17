// Supabase Edge Function: забирает рейтинг с DropBall (сайт не разрешает запросы из браузера).
// Работает только по белому списку адресов: страница игрока https://dropball.app/player/<key>.
// Деплой: Dashboard → Edge Functions → ext-proxy (Verify JWT выключен) или
//   npx supabase functions deploy ext-proxy --no-verify-jwt --project-ref <ref>

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

async function dropball(url: string) {
  if (!/^https:\/\/dropball\.app\/player\/[A-Za-z0-9._-]+$/.test(url)) return json({ error: 'bad url' }, 400);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PadelLvlBot/1.0)' } });
  if (!res.ok) return json({ error: `dropball ${res.status}` }, 502);
  const html = await res.text();
  const rating =
    html.match(/share-player__rating-value">([\d.,]+)</)?.[1] ?? html.match(/рейтинг\s+([\d.,]+)\s+у DropBall/)?.[1] ?? null;
  const level = html.match(/<dt>Рівень<\/dt><dd>([^<]+)<\/dd>/)?.[1]?.trim() ?? null;
  return json({ rating: rating ? Number(rating.replace(',', '.')) : null, level });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const body = await req.json();
    if (body?.source === 'dropball') return await dropball(String(body.url ?? ''));
    return json({ error: 'unknown source' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
