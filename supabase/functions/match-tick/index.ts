// Прогноз матчу (#13): таймер, запуск рендера й відправка відео-постера в чат.
// Викликає pg_cron через match_kick() щохвилини, коли є що робити, і база одразу після рендера (match_rendered).
// 1. Таймер сплив — пост: «Голосування закрито, готуємо постер…», кнопки зникають.
// 2. Запуск рендера — GitHub Actions, workflow poster.yml (раннер сам бере чергу з бази, рендерить і кладе MP4 у match-video).
// 3. Відео готове — sendVideo у відповідь на пост, файл одразу видаляємо (у Telegram лишається своя копія).
// 4. Постер не вийшов — пост: «Постер цього разу не вийшов».
// Verify JWT — вимкнено: функція нічого не приймає ззовні, лише виконує те, що чекає в базі; повторний виклик нічого не дублює.
// Секрети (вже є): TELEGRAM_BOT_TOKEN, GH_ACTIONS_TOKEN (fine-grained токен на репозиторій padel-lvl, Actions: Read and write).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const REPO = 'LarinDmitry/padel-lvl';
const WORKFLOW = 'poster.yml';
const REF = 'main';
const BUCKET = 'match-video';

const CLOSING = '\n\n🔒 <b>Голосування закрито</b>, готуємо постер…';
const DONE = '\n\n🔒 <b>Голосування закрито.</b> Постер із голосами — у відповіді 👇';
const FAILED = '\n\n🔒 <b>Голосування закрито.</b> Постер цього разу не вийшов 😔';

Deno.serve(async () => {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) return new Response('no token', { status: 500 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const tg = (method: string, body: unknown) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then((r) => r.json())
      .catch((e) => ({ ok: false, description: String(e) }));
  const editPost = (chatId: number, messageId: number | null, text: string | null) =>
    messageId && text
      ? tg('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
      : Promise.resolve(null);
  const count = { closed: 0, dispatched: false, sent: 0, failed: 0, cleaned: 0 };

  // 1. таймер сплив
  const closed = await admin.rpc('match_close_take');
  if (closed.error) console.error(closed.error);
  for (const m of (closed.data ?? []) as { id: string; chat_id: number; message_id: number | null; post_text: string | null }[]) {
    await editPost(m.chat_id, m.message_id, m.post_text && m.post_text + CLOSING);
    count.closed++;
  }

  // 2. запуск рендера (не частіше разу на 6 хвилин; раннер бере всю чергу)
  const need = await admin.rpc('match_dispatch_take');
  if (need.error) console.error(need.error);
  if (need.data === true) {
    const gh = Deno.env.get('GH_ACTIONS_TOKEN');
    if (gh) {
      const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + gh,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'padel-lvl-poster',
        },
        body: JSON.stringify({ ref: REF }),
      });
      count.dispatched = res.status === 204;
      if (res.status !== 204) console.warn('dispatch status', res.status);
    } else console.warn('no GH_ACTIONS_TOKEN');
  }

  // 3. відео готове — надіслати й видалити файл
  const ready = await admin.rpc('match_send_take');
  if (ready.error) console.error(ready.error);
  for (const m of (ready.data ?? []) as {
    id: string; chat_id: number; message_id: number | null; video_path: string; caption: string | null; post_text: string | null;
  }[]) {
    let ok = false;
    let err = '';
    try {
      const { data: file, error } = await admin.storage.from(BUCKET).download(m.video_path);
      if (error || !file) throw new Error('download: ' + (error?.message ?? 'no file'));
      const fd = new FormData();
      fd.append('chat_id', String(m.chat_id));
      fd.append('video', file, 'prognoz.mp4');
      fd.append('width', '1920');
      fd.append('height', '1080');
      fd.append('supports_streaming', 'true');
      if (m.caption) {
        fd.append('caption', m.caption);
        fd.append('parse_mode', 'HTML');
      }
      if (m.message_id) fd.append('reply_parameters', JSON.stringify({ message_id: m.message_id, allow_sending_without_reply: true }));
      const res = await fetch(`https://api.telegram.org/bot${token}/sendVideo`, { method: 'POST', body: fd }).then((r) => r.json());
      ok = !!res?.ok;
      if (!ok) err = String(res?.description ?? 'sendVideo failed');
    } catch (e) {
      err = (e as Error).message;
    }
    await admin.storage.from(BUCKET).remove([m.video_path]);
    await admin.rpc('match_finish', { p_match: m.id, p_ok: ok, p_error: ok ? null : err });
    if (ok) {
      await editPost(m.chat_id, m.message_id, m.post_text && m.post_text + DONE);
      await admin.from('bot_log').insert({ chat_id: m.chat_id, chat_type: 'group', cmd: 'match_poster', found: 1 });
      count.sent++;
    } else console.warn('match send failed', err);
  }

  // 4. постер не вийшов
  const failed = await admin.rpc('match_fail_take');
  if (failed.error) console.error(failed.error);
  for (const m of (failed.data ?? []) as {
    id: string; chat_id: number; message_id: number | null; created_by: number; post_text: string | null; video_path: string | null;
  }[]) {
    if (m.video_path) await admin.storage.from(BUCKET).remove([m.video_path]);
    await editPost(m.chat_id, m.message_id, m.post_text && m.post_text + FAILED);
    await admin.from('bot_log').insert({ chat_id: m.chat_id, chat_type: 'group', cmd: 'match_poster', found: 0 });
    count.failed++;
  }

  // 5. прибрати файли, що могли лишитися (старші за годину)
  const { data: files } = await admin.storage.from(BUCKET).list('', { limit: 100 });
  const stale = (files ?? [])
    .filter((f) => f.created_at && Date.parse(f.created_at) < Date.now() - 3600_000)
    .map((f) => f.name);
  if (stale.length) {
    await admin.storage.from(BUCKET).remove(stale);
    count.cleaned = stale.length;
  }

  console.log(JSON.stringify(count));
  return new Response(JSON.stringify(count), { headers: { 'Content-Type': 'application/json' } });
});
