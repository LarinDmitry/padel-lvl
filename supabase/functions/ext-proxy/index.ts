// Supabase Edge Function: забирает данные с сайтов, которые не разрешают запросы из браузера.
// Работает только по белому списку: страница игрока DropBall и публичная страница t.me.
// Деплой: npx supabase functions deploy ext-proxy --no-verify-jwt --project-ref <ref>

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const UA = 'Mozilla/5.0 (compatible; PadelLvlBot/1.0)';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

async function dropball(url: string) {
  if (!/^https:\/\/dropball\.app\/player\/[A-Za-z0-9._-]+$/.test(url)) return json({ error: 'bad url' }, 400);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return json({ error: `dropball ${res.status}` }, 502);
  const html = await res.text();
  const rating = html.match(/share-player__rating-value">([\d.,]+)</)?.[1] ?? html.match(/рейтинг\s+([\d.,]+)\s+у DropBall/)?.[1] ?? null;
  const level = html.match(/<dt>Рівень<\/dt><dd>([^<]+)<\/dd>/)?.[1]?.trim() ?? null;
  return json({ rating: rating ? Number(rating.replace(',', '.')) : null, level });
}

async function telegram(username: string) {
  if (!/^[a-z0-9_]{4,32}$/i.test(username)) return json({ error: 'bad username' }, 400);
  const res = await fetch(`https://t.me/${username}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) return json({ error: `t.me ${res.status}` }, 502);
  const html = await res.text();
  const img = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  // Если фото скрыто, Telegram отдаёт свой логотип.
  if (!img || /telegram\.org\/img\//.test(img)) return json({ error: 'no photo' }, 404);
  const pic = await fetch(img, { headers: { 'User-Agent': UA } });
  if (!pic.ok) return json({ error: 'photo fetch failed' }, 502);
  return new Response(pic.body, {
    headers: { ...CORS, 'Content-Type': pic.headers.get('content-type') ?? 'image/jpeg' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const body = await req.json();
    if (body?.source === 'dropball') return await dropball(String(body.url ?? ''));
    if (body?.source === 'telegram') return await telegram(String(body.username ?? ''));
    return json({ error: 'unknown source' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
