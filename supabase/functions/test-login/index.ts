// Вход администратора в тестовый аккаунт («Увійти як» на странице «Адмін»).
// Разрешено только: вызывающий — администратор, цель — пользователь с меткой test в user_metadata.
// Паролей нет: отдаём одноразовый token_hash, клиент обменивает его на сессию через auth.verifyOtp.
// Verify JWT выключен (публичный ключ нового формата не JWT); пользователя проверяем сами.
import { createClient } from 'jsr:@supabase/supabase-js@2';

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

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!caller.user) return json({ error: 'Потрібно увійти' }, 401);
    const { data: prof } = await admin.from('profiles').select('is_admin').eq('id', caller.user.id).maybeSingle();
    if (!prof?.is_admin) return json({ error: 'Лише для адміністраторів' }, 403);

    const { user_id } = (await req.json()) as { user_id?: string };
    if (!user_id) return json({ error: 'Не вказано користувача' }, 400);
    const { data: target, error } = await admin.auth.admin.getUserById(user_id);
    if (error || !target.user) return json({ error: 'Користувача не знайдено' }, 404);
    if (target.user.user_metadata?.test !== true || !target.user.email) {
      return json({ error: 'Увійти можна лише в тестовий акаунт' }, 403);
    }

    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: target.user.email });
    if (linkError) return json({ error: linkError.message }, 500);
    return json({ token_hash: link.properties.hashed_token });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
