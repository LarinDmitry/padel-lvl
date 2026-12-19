// Бот @padel_lvl_bot: команди /start і /stop для сповіщень (ідея 4) і блокування/розблокування бота.
// Verify JWT — вимкнено: Telegram надсилає оновлення без JWT. Справжність перевіряємо секретом вебхука
// (заголовок X-Telegram-Bot-Api-Secret-Token); секрет виводиться з TELEGRAM_BOT_TOKEN, окремо зберігати нічого не треба.
// Підключення вебхука: суперадмін на сайті («Суперадмін» → «Бот Telegram») — POST {setup: true} зі своїм JWT.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SITE = (Deno.env.get('SITE_URL') ?? 'https://larindmitry.github.io/padel-lvl/').replace(/\/?$/, '/');
const SELF_URL = `${Deno.env.get('SUPABASE_URL')}/functions/v1/bot-webhook`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function webhookSecret(token: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('padel-lvl-webhook:' + token)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

const TEXT = {
  on: '✅ Сповіщення увімкнено. Напишу, коли вас оцінять, коли зміниться категорія й коли вистачить оцінок для картки гравця. Не частіше разу на годину й не вночі.\n\n/stop — вимкнути. Окремі події налаштовуються у вашому профілі на сайті.',
  off: '🔕 Сповіщення вимкнено.\n\n/start — увімкнути знову.',
  none: `👋 Це бот Padel LVL — бази рівнів гравців у падел.\n\nУвійдіть на сайті через Telegram і створіть свій профіль — тоді я повідомлятиму, коли вас оцінять:\n${SITE}`,
  help: '/start — увімкнути сповіщення\n/stop — вимкнути сповіщення',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) return json({ error: 'no token' }, 500);
  const secret = await webhookSecret(token);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const tg = (method: string, body: unknown) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json());

  // ---- оновлення від Telegram ----
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== null) {
    if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return json({ error: 'forbidden' }, 403);
    try {
      const upd = await req.json();
      // користувач заблокував або розблокував бота
      const member = upd.my_chat_member;
      if (member?.chat?.type === 'private' && member.from?.id) {
        const status = member.new_chat_member?.status;
        if (status === 'kicked') await admin.rpc('bot_set_notify', { p_telegram_id: member.from.id, p_blocked: true });
        if (status === 'member') await admin.rpc('bot_set_notify', { p_telegram_id: member.from.id, p_blocked: false });
        return json({ ok: true });
      }
      const msg = upd.message;
      if (!msg || msg.chat?.type !== 'private' || !msg.from?.id) return json({ ok: true });
      const cmd = String(msg.text ?? '').trim().split(/[\s@]/)[0].toLowerCase();
      let reply = TEXT.help;
      if (cmd === '/start' || cmd === '/stop') {
        const stop = cmd === '/stop';
        const { data } = await admin.rpc('bot_set_notify', { p_telegram_id: msg.from.id, p_stopped: stop, p_blocked: false });
        reply = data === 'none' ? TEXT.none : stop ? TEXT.off : TEXT.on;
      }
      await tg('sendMessage', { chat_id: msg.chat.id, text: reply, link_preview_options: { is_disabled: true } });
    } catch (e) {
      console.error(e);
    }
    return json({ ok: true }); // Telegram повторює оновлення, доки не отримає 200
  }

  // ---- підключення вебхука (суперадмін) ----
  try {
    const body = await req.json().catch(() => ({}));
    if (!body?.setup) return json({ error: 'bad request' }, 400);
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!caller?.user) return json({ error: 'Потрібно увійти' }, 401);
    const { data: prof } = await admin.from('profiles').select('is_superadmin').eq('id', caller.user.id).single();
    if (!prof?.is_superadmin) return json({ error: 'Лише для суперадміністратора' }, 403);

    const info = await tg('getWebhookInfo', {});
    const current = info?.result?.url ?? '';
    if (current && current !== SELF_URL && !body.force) {
      return json({ connected: false, current, message: 'У бота вже є інший вебхук — не замінюємо без force' });
    }
    if (body.check) return json({ connected: current === SELF_URL, current, pending: info?.result?.pending_update_count ?? 0, last_error: info?.result?.last_error_message ?? null });
    const set = await tg('setWebhook', {
      url: SELF_URL,
      secret_token: secret,
      allowed_updates: ['message', 'my_chat_member'],
      drop_pending_updates: true,
    });
    await tg('setMyCommands', {
      commands: [
        { command: 'start', description: 'Увімкнути сповіщення' },
        { command: 'stop', description: 'Вимкнути сповіщення' },
      ],
    });
    return json({ connected: !!set?.ok, current: SELF_URL, message: set?.description ?? null });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
