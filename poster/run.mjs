// Рендер відео-постерів «Прогноз матчу» (#13) у GitHub Actions (workflow poster.yml).
// Бере з бази матчі, у яких сплив таймер (match_render_queue — дані гравців і голоси на цю мить),
// рендерить MP4 (render.mjs), кладе в приватний бакет match-video і повідомляє базу (match_rendered).
// Далі функція match-tick одразу надсилає відео в чат і видаляє файл — постійно відео ніде не зберігаємо.
// Репозиторій публічний: у лог — лише кількість, без даних матчів.
// Змінні оточення: SUPABASE_URL, SUPABASE_SECRET_KEY (secret key `github_cutout`).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const URL_ = process.env.SUPABASE_URL.replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SECRET_KEY;
const HEADERS = { apikey: KEY, Authorization: `Bearer ${KEY}` };

async function rpc(name, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

function render(out, data, theme) {
  const args = [join(here, 'render.mjs'), out, data, theme];
  try {
    execFileSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  } catch {
    // разова повторна спроба: фото гравців вантажаться з мережі
    execFileSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  }
}

const queue = (await rpc('match_render_queue', { p_limit: 5 })) ?? [];
let ok = 0;
let failed = 0;
for (const m of queue) {
  const dir = mkdtempSync(join(tmpdir(), 'match-'));
  try {
    const data = join(dir, 'match.json');
    const out = join(dir, 'poster.mp4');
    writeFileSync(data, JSON.stringify(m.data));
    render(out, data, m.theme);
    const path = `${m.id}.mp4`;
    const up = await fetch(`${URL_}/storage/v1/object/match-video/${path}`, {
      method: 'POST',
      headers: { ...HEADERS, 'Content-Type': 'video/mp4', 'x-upsert': 'true' },
      body: readFileSync(out),
    });
    if (!up.ok) throw new Error(`upload: HTTP ${up.status}`);
    await rpc('match_rendered', { p_match: m.id, p_path: path, p_error: null });
    ok++;
  } catch (e) {
    failed++;
    await rpc('match_rendered', { p_match: m.id, p_path: null, p_error: String(e?.message ?? e).slice(0, 300) }).catch(() => {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(`Постери: у черзі ${queue.length}, надіслано на відправку ${ok}, помилок ${failed}`);
