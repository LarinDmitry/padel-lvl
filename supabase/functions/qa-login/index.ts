// Тестовый вход (QA) для проверки интерфейса по ролям. Только для суперадмина:
// вызов должен нести JWT суперадмина (Authorization: Bearer …), иначе 403.
// Пускает лишь в тестовые аккаунты: qa_free_N, qa_pro_N, qa_admin_N и новые qa_ui_* (суперадминов — никогда).
// Для qa_ui_* без аккаунта создаёт нового пользователя — как первый вход через Telegram.
// Перед продакшеном функцию удалить.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const ROLE_NICK = /^qa_(free|pro|admin)_[0-9]{1,2}$/;
const NEW_NICK = /^qa_ui_[a-z0-9_]{1,24}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });

    // кто вызывает: только суперадмин
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!caller?.user) return json({ error: 'Тестовий вхід доступний лише суперадміністратору' }, 403);
    const { data: me } = await admin.from('profiles').select('is_superadmin').eq('id', caller.user.id).maybeSingle();
    if (!me?.is_superadmin) return json({ error: 'Тестовий вхід доступний лише суперадміністратору' }, 403);

    const body = await req.json().catch(() => ({}));
    const nick = String(body?.telegram ?? '').trim().toLowerCase().replace(/^@/, '');
    if (!ROLE_NICK.test(nick) && !NEW_NICK.test(nick)) return json({ error: 'Лише тестові акаунти qa_*' }, 400);

    let { data: profile } = await admin.from('profiles').select('id, is_test, is_superadmin').eq('telegram', nick).maybeSingle();
    if (!profile) {
      if (!NEW_NICK.test(nick)) return json({ error: 'Немає такого тестового акаунта' }, 404);
      const email = `${nick}@qa.padel-lvl.app`;
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { test: true, qa: true, telegram: nick },
      });
      if (error) throw error;
      const id = created.user!.id;
      const { error: pErr } = await admin.from('profiles').insert({
        id,
        telegram_id: -Math.floor(100000 + Math.random() * 900000000),
        telegram: nick,
        display_name: String(body?.name ?? nick).slice(0, 60),
        is_test: true,
      });
      if (pErr) throw pErr;
      // как в telegram-auth: внесённый раньше профиль с этим ником переходит к новому пользователю
      await admin.from('players').update({ owner_id: id }).eq('telegram', nick).is('owner_id', null);
      profile = { id, is_test: true, is_superadmin: false };
    }
    if (!profile.is_test || profile.is_superadmin) return json({ error: 'Цей акаунт не тестовий' }, 403);

    const { data: user } = await admin.auth.admin.getUserById(profile.id);
    const email = user?.user?.email;
    if (!email) return json({ error: 'У тестового акаунта немає email' }, 500);
    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (linkErr) throw linkErr;
    return json({ token_hash: link.properties.hashed_token });
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
