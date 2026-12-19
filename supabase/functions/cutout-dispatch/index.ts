// Запуск вирізання фону (GitHub Actions → workflow «Cutout») одразу після нового фото гравця.
// Браузер спершу кладе оригінал фото й викликає set_photo_source (там ліміт 10 фото на добу),
// потім — цю функцію. Запускаємо лише якщо в користувача щойно був такий запит; workflow сам бере всю чергу з бази.
// Секрет (кладе власник у Supabase → Edge Functions → Secrets): GH_ACTIONS_TOKEN — fine-grained токен
// лише на репозиторій padel-lvl з правом Actions: Read and write. Verify JWT — увімкнено.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const REPO = 'LarinDmitry/padel-lvl';
const WORKFLOW = 'cutout.yml';
const REF = 'main';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!caller?.user) return json({ error: 'Потрібно увійти' }, 401);

    const { data: recent, error } = await admin.rpc('cutout_recent_request', { p_user: caller.user.id });
    if (error) throw error;
    if (!recent) return json({ started: false });

    const token = Deno.env.get('GH_ACTIONS_TOKEN');
    if (!token) return json({ started: false, reason: 'no token' });
    const res = await fetch('https://api.github.com/repos/' + REPO + '/actions/workflows/' + WORKFLOW + '/dispatches', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'padel-lvl-cutout',
      },
      body: JSON.stringify({ ref: REF }),
    });
    // 204 — запущено; інакше не страшно: workflow однаково підбере чергу за розкладом
    if (res.status !== 204) console.warn('dispatch status', res.status);
    return json({ started: res.status === 204 });
  } catch (e) {
    console.error(e);
    return json({ started: false }, 200);
  }
});
