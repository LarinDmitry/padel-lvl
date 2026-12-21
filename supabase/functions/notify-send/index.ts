// Розсилка сповіщень у Telegram (ідея 4) і нагадувань про переоцінку (#11).
// Викликає pg_cron через notify_kick() раз на 5 хвилин, коли є що слати.
// Усі правила (кому, коли, не частіше разу на годину, тиша 22:00–10:00, переоцінка — раз на тиждень) — у базі
// (notify_take, rerate_take). Тут лише текст і відправка.
// Verify JWT — вимкнено: функція нічого не приймає ззовні, лише розсилає чергу за правилами; повторний виклик нічого не дублює.
// Секрет: TELEGRAM_BOT_TOKEN (вже є). SITE_URL — адреса сайту (за замовчуванням GitHub Pages).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SITE = (Deno.env.get('SITE_URL') ?? 'https://larindmitry.github.io/padel-lvl/').replace(/\/?$/, '/');
const LEVEL_CODES = ['D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A'];
const GROUP = (c: number) => (c <= 2 ? 'D' : c <= 5 ? 'C' : c <= 8 ? 'B' : 'A');

interface Row {
  user_id: string;
  telegram_id: number;
  is_pro: boolean;
  player_id: string;
  ids: number[];
  n_vote: number;
  n_skills: number;
  card: boolean;
  level_from: number | null;
  level_to: number | null;
  level_votes: number;
  skill_raters: number;
  has_card: boolean;
}

/** 1 оцінка, 2 оцінки, 5 оцінок */
function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}
const link = (path: string) => `${SITE}?from=tg#/player/${path}`;

// ---- переоцінка (#11) ----
interface RerateRow {
  user_id: string;
  telegram_id: number;
  players: { id: string; name: string; level: number | null }[];
}

/** Звичайний текст (без HTML): кнопки бота потім позначають рядки ✅ / 💤, редагуючи цей самий текст. */
function buildRerate(r: RerateRow) {
  const lines = ['🔄 Ви оцінювали цих гравців понад 3 місяці тому. Чи змінився їхній рівень?', ''];
  r.players.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.name} — ${p.level ? `ви ставили ${LEVEL_CODES[p.level - 1]}` : 'ви оцінювали навички'}`);
  });
  lines.push(
    '',
    '«Без змін» — оцінка лишається, нагадаю через 3 місяці. «Переоцінити» — відкриє профіль з оцінкою рівня й навичок. «Не граємо» — більше не нагадувати про гравця.',
    '',
    '/stop — вимкнути сповіщення',
  );
  const buttons = r.players.map((p, i) => [
    { text: `${i + 1}: Без змін`, callback_data: `rk:${p.id}` },
    { text: `${i + 1}: Переоцінити`, url: `${SITE}?from=tg#/player/${p.id}/rerate` },
    { text: `${i + 1}: Не граємо`, callback_data: `rs:${p.id}` },
  ]);
  return { text: lines.join('\n'), buttons };
}

function build(r: Row): { text: string; buttons: { text: string; url: string }[][] } {
  const lines: string[] = [];
  const buttons: { text: string; url: string }[][] = [[{ text: 'Відкрити профіль', url: link(r.player_id) }]];

  if (r.n_vote || r.n_skills) {
    const parts: string[] = [];
    if (r.n_vote) parts.push('+' + plural(r.n_vote, 'оцінка рівня', 'оцінки рівня', 'оцінок рівня'));
    if (r.n_skills) parts.push('+' + plural(r.n_skills, 'оцінка навичок', 'оцінки навичок', 'оцінок навичок'));
    lines.push(`⭐ <b>Вас оцінили:</b> ${parts.join(', ')}.`);
    lines.push(`Тепер оцінок рівня: ${r.level_votes}, навичок: ${r.skill_raters}.`);
  }

  if (r.level_from != null && r.level_to != null && GROUP(r.level_from) !== GROUP(r.level_to)) {
    const up = r.level_to > r.level_from;
    lines.push(
      `${up ? '📈' : '📉'} <b>Ваша категорія тепер ${LEVEL_CODES[r.level_to - 1]}</b> (була ${LEVEL_CODES[r.level_from - 1]}).`,
    );
  }

  if (r.card && !r.has_card) {
    if (r.is_pro) {
      lines.push('🃏 <b>Оцінок достатньо для картки гравця!</b> Створіть її у своєму профілі.');
      buttons.push([{ text: 'Створити картку', url: link(`${r.player_id}/card`) }]);
    } else {
      lines.push('🃏 <b>Оцінок достатньо для картки гравця!</b> Картка — у Pro.');
      buttons.push([{ text: 'Оформити Pro', url: `${SITE}?from=tg#/pro` }]);
    }
  } else if (!r.is_pro && (r.n_vote || r.n_skills)) {
    lines.push('🔒 Хто й як вас оцінив, історія рівня й картка гравця — у Pro.');
  }

  lines.push('', `<a href="${link(`${r.player_id}/notify`)}">Налаштувати сповіщення</a> · /stop — вимкнути`);
  return { text: lines.join('\n'), buttons };
}

Deno.serve(async () => {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) return new Response('no token', { status: 500 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data, error } = await admin.rpc('notify_take', { p_limit: 50 });
  if (error) {
    console.error(error);
    return new Response('take failed', { status: 500 });
  }
  const rows = (data ?? []) as Row[];
  const count = { ok: 0, blocked: 0, retry: 0, empty: 0 };

  for (const r of rows) {
    // нічого суттєвого (категорія повернулася до тієї ж букви, картку вже створили) — позначаємо без відправки
    const levelChanged = r.level_from != null && r.level_to != null && GROUP(r.level_from) !== GROUP(r.level_to);
    if (!r.n_vote && !r.n_skills && !levelChanged && !(r.card && !r.has_card)) {
      await admin.rpc('notify_done', { p_user: r.user_id, p_ids: r.ids, p_result: 'skip' });
      count.empty++;
      continue;
    }
    const msg = build(r);
    let result = 'retry';
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: r.telegram_id,
          text: msg.text,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: msg.buttons },
        }),
      });
      if (res.ok) result = 'ok';
      else {
        const body = await res.json().catch(() => ({}));
        const desc = String(body?.description ?? '');
        // 403 — бот заблоковано / не дозволено писати; 400 chat not found — людина ніколи не відкривала бота
        if (res.status === 403 || (res.status === 400 && /chat not found|user is deactivated/i.test(desc))) result = 'blocked';
        else console.warn('telegram', res.status, desc);
      }
    } catch (e) {
      console.warn('telegram fetch', e);
    }
    await admin.rpc('notify_done', { p_user: r.user_id, p_ids: r.ids, p_result: result });
    count[result as 'ok' | 'blocked' | 'retry']++;
    await new Promise((ok) => setTimeout(ok, 50)); // Telegram: ≤ 30 повідомлень на секунду
  }

  // нагадування про переоцінку: після звичайних сповіщень (тим, кому щойно написали, база дасть годину перерви)
  const rr = await admin.rpc('rerate_take', { p_limit: 30 });
  if (rr.error) console.error(rr.error);
  const rerate = { ok: 0, blocked: 0, retry: 0 };
  for (const r of (rr.data ?? []) as RerateRow[]) {
    const msg = buildRerate(r);
    let result: 'ok' | 'blocked' | 'retry' = 'retry';
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: r.telegram_id,
          text: msg.text,
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: msg.buttons },
        }),
      });
      if (res.ok) result = 'ok';
      else {
        const body = await res.json().catch(() => ({}));
        const desc = String(body?.description ?? '');
        if (res.status === 403 || (res.status === 400 && /chat not found|user is deactivated/i.test(desc))) result = 'blocked';
        else console.warn('telegram rerate', res.status, desc);
      }
    } catch (e) {
      console.warn('telegram rerate fetch', e);
    }
    if (result !== 'ok') await admin.rpc('rerate_done', { p_user: r.user_id, p_result: result });
    else await admin.from('bot_log').insert({ chat_id: r.telegram_id, chat_type: 'private', cmd: 'rerate_prompt', found: r.players.length });
    rerate[result]++;
    await new Promise((ok) => setTimeout(ok, 50));
  }

  console.log(JSON.stringify({ ...count, rerate }));
  return new Response(JSON.stringify({ ...count, rerate }), { headers: { 'Content-Type': 'application/json' } });
});
