// Вход через Telegram Login Widget.
// 1) проверяем подпись данных от Telegram токеном бота (секрет TELEGRAM_BOT_TOKEN);
// 2) создаём или находим пользователя Supabase и его профиль;
// 3) привязываем к нему игрока с тем же @username, если его раньше внёс кто-то другой;
// 4) отдаём одноразовый token_hash, клиент обменивает его на сессию через auth.verifyOtp.
// Verify JWT у функции выключен: вызывается до входа.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function verifyTelegram(data: Record<string, string>, botToken: string): Promise<boolean> {
  const { hash, ...rest } = data;
  if (!hash) return false;
  const checkString = Object.keys(rest)
    .filter((k) => rest[k] !== undefined && rest[k] !== null && rest[k] !== '')
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join('\n');
  const secret = await crypto.subtle.digest('SHA-256', enc.encode(botToken));
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, enc.encode(checkString)));
  return sig === hash;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    if (!botToken) return json({ error: 'TELEGRAM_BOT_TOKEN не налаштований' }, 500);

    const raw = (await req.json()) as Record<string, unknown>;
    const data: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) if (v !== undefined && v !== null) data[k] = String(v);

    if (!(await verifyTelegram(data, botToken))) return json({ error: 'Підпис Telegram не сходиться' }, 401);
    // данные входа одноразовые по смыслу: принимаем только свежие (час), чтобы перехваченную ссылку нельзя было использовать потом
    if (Date.now() / 1000 - Number(data.auth_date) > 3600) return json({ error: 'Дані входу застаріли, спробуйте ще раз' }, 401);

    const username = (data.username ?? '').toLowerCase();
    if (!/^[a-z0-9_]{4,32}$/.test(username)) {
      return json({ error: 'У вашому Telegram немає @username. Додайте його в налаштуваннях Telegram і спробуйте ще раз.' }, 400);
    }
    const tgId = Number(data.id);
    const displayName = [data.first_name, data.last_name].filter(Boolean).join(' ').trim() || username;

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const email = `tg${tgId}@telegram.padel-lvl.app`;
    const { data: existing } = await admin.from('profiles').select('id').eq('telegram_id', tgId).maybeSingle();
    let userId = existing?.id as string | undefined;

    if (!userId) {
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { telegram_id: tgId, telegram: username, name: displayName },
      });
      if (error && !/already/i.test(error.message)) throw error;
      userId = created?.user?.id;
      if (!userId) {
        // Пользователь уже есть в auth, но профиля нет (например, прервался прошлый вход).
        const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list.users.find((u) => u.email === email)?.id;
      }
      if (!userId) throw new Error('Не вдалося створити користувача');
    }

    // Ник в Telegram мог смениться: освобождаем его у другого профиля, если он там завис.
    await admin.from('profiles').update({ telegram: `old_${tgId}` }).eq('telegram', username).neq('id', userId);
    const { error: upErr } = await admin.from('profiles').upsert(
      { id: userId, telegram_id: tgId, telegram: username, display_name: displayName, updated_at: new Date().toISOString() },
      { onConflict: 'id' },
    );
    if (upErr) throw upErr;

    // Профиль игрока с этим @username, внесённый кем-то ранее, переходит к владельцу.
    const { data: own } = await admin.from('players').select('id').eq('owner_id', userId).maybeSingle();
    if (!own) {
      await admin.from('players').update({ owner_id: userId }).eq('telegram', username).is('owner_id', null);
    }

    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (linkErr) throw linkErr;
    return json({ token_hash: link.properties.hashed_token });
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
