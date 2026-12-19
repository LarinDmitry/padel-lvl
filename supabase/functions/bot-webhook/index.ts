// Бот @padel_lvl_bot: команди /start і /stop для сповіщень (ідея 4) і блокування/розблокування бота;
// «Попросити оцінку» через бота (ідея 6): запрошення власнику в особисті й вбудований режим (@padel_lvl_bot у будь-якому чаті).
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
  // те, що отримає знайомий
  invite: 'Привіт! Оціни, будь ласка, мій рівень у паделі — це займе хвилину 🎾',
  // власнику в особисті, над карткою / текстом запрошення
  ready: (card: boolean) =>
    `Ваше запрошення оцінити рівень готове 👇\n\nНатисніть «Надіслати знайомому» й виберіть чат — туди піде ${card ? 'ваша картка гравця' : 'запрошення'} з кнопкою «Оцінити». Можна надіслати кільком людям.`,
};
const rateUrl = (playerId: string) => `${SITE}?from=tg#/player/${playerId}/rate`;
const profileUrl = (playerId: string) => `${SITE}?from=tg#/player/${playerId}`;
const rateKeyboard = (playerId: string) => ({ inline_keyboard: [[{ text: '⭐ Оцінити', url: rateUrl(playerId) }]] });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) return json({ error: 'no token' }, 500);
  const secret = await webhookSecret(token);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  // власний (не тестовий) профіль гравця за Telegram id
  const ownPlayer = async (telegramId: number | undefined) => {
    if (!telegramId) return null;
    const { data: prof } = await admin.from('profiles').select('id, is_test').eq('telegram_id', telegramId).maybeSingle();
    if (!prof || prof.is_test) return null;
    const { data: pl } = await admin.from('players').select('id').eq('owner_id', prof.id).eq('is_test', false).limit(1).maybeSingle();
    return pl as { id: string } | null;
  };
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
      // вбудований режим: людина набрала @padel_lvl_bot у будь-якому чаті
      if (upd.inline_query?.id) {
        const q = upd.inline_query;
        const pl = await ownPlayer(q.from?.id);
        if (!pl) {
          await tg('answerInlineQuery', {
            inline_query_id: q.id,
            results: [],
            cache_time: 30,
            is_personal: true,
            button: { text: 'Спершу створіть профіль на сайті', start_parameter: 'inline' },
          });
          return json({ ok: true });
        }
        const { data: share } = await admin.from('card_share').select('file_id').eq('player_id', pl.id).maybeSingle();
        const results: unknown[] = [];
        if (share?.file_id) {
          results.push({ type: 'photo', id: 'card', photo_file_id: share.file_id, caption: TEXT.invite, reply_markup: rateKeyboard(pl.id) });
        }
        results.push({
          type: 'article',
          id: 'text',
          title: 'Попросити оцінити мій рівень',
          description: share?.file_id ? 'Текстом, без картки' : 'Запрошення з кнопкою «Оцінити»',
          input_message_content: { message_text: `${TEXT.invite}\n${rateUrl(pl.id)}`, link_preview_options: { is_disabled: true } },
          reply_markup: rateKeyboard(pl.id),
        });
        await tg('answerInlineQuery', { inline_query_id: q.id, results, cache_time: 30, is_personal: true });
        return json({ ok: true });
      }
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

  // ---- запити із сайту (зі своїм JWT) ----
  try {
    const body = await req.json().catch(() => ({}));
    if (!body?.setup && !body?.invite) return json({ error: 'bad request' }, 400);
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!caller?.user) return json({ error: 'Потрібно увійти' }, 401);

    // «Попросити оцінку» через бота: надіслати власнику запрошення (з карткою, якщо сайт її передав)
    if (body.invite) {
      const uid = caller.user.id;
      const { data: pl } = await admin.from('players').select('id, owner_id').eq('id', String(body.player_id ?? '')).maybeSingle();
      if (!pl || pl.owner_id !== uid) return json({ error: 'Просити оцінку можна лише для свого профілю' }, 403);
      const { data: me } = await admin.from('profiles').select('telegram_id').eq('id', uid).single();
      const keyboard = {
        inline_keyboard: [
          [{ text: '📨 Надіслати знайомому', switch_inline_query: '' }],
          [{ text: 'Відкрити мій профіль', url: profileUrl(pl.id) }],
        ],
      };
      const image = typeof body.image === 'string' ? body.image : null;
      let res: { ok?: boolean; error_code?: number; description?: string; result?: { photo?: { file_id: string }[] } };
      if (image) {
        if (!new RegExp(`^${uid}/[\\w.-]+\\.jpg$`).test(image)) return json({ error: 'bad image' }, 400);
        const { data: file, error } = await admin.storage.from('card-share').download(image);
        if (error || !file) return json({ error: 'Не вдалося прочитати картинку картки' }, 500);
        const fd = new FormData();
        fd.append('chat_id', String(me!.telegram_id));
        fd.append('photo', file, 'card.jpg');
        fd.append('caption', TEXT.ready(true));
        fd.append('reply_markup', JSON.stringify(keyboard));
        res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: fd }).then((r) => r.json());
        await admin.storage.from('card-share').remove([image]); // Telegram уже зберіг фото в себе
        const fileId = res.ok ? res.result?.photo?.at(-1)?.file_id : null;
        if (fileId) await admin.from('card_share').upsert({ player_id: pl.id, file_id: fileId, updated_at: new Date().toISOString() });
      } else {
        res = await tg('sendMessage', { chat_id: me!.telegram_id, text: TEXT.ready(false), reply_markup: keyboard });
        await admin.from('card_share').delete().eq('player_id', pl.id); // картки немає — і вбудований режим без неї
      }
      if (!res.ok) {
        const blocked = res.error_code === 403 || /chat not found/i.test(res.description ?? '');
        return json({ sent: false, reason: blocked ? 'blocked' : 'error', message: res.description ?? null });
      }
      return json({ sent: true, card: !!image });
    }

    // ---- підключення вебхука (суперадмін) ----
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
      allowed_updates: ['message', 'my_chat_member', 'inline_query'],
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
