// Рендер постера «Прогноз матчу» (#13): шаблон templates/wide, фон — тема з poster/themes/.
//   node poster/render.mjs <вихід.mp4|вихід.png> [дані.json|-] [тема|фон.mp4]
// .mp4 — відео 1920×1080 зі звуком: анімований фон themes/<тема>/bg.mp4 + гравці й таблички поверх.
// Тема — led-vogon (типово) або lazer; замість теми можна дати файл .mp4 (16:9, зі звуком) — для проби нового фону.
// .png — статичний постер 1600×900 на фоні themes/<тема>/bg.webp.
// Без файлу даних — приклад poster/sample/match.js. З файлом — він стає poster/match.js (у .gitignore).
// Потрібні Chrome (змінна CHROME або стандартний шлях) і ffmpeg (змінна FFMPEG або в PATH) — для .mp4.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [out, dataArg, bgArg] = process.argv.slice(2);
const dataFile = dataArg && dataArg !== '-' ? dataArg : null;
const customBg = bgArg && /\.mp4$/i.test(bgArg) ? resolve(bgArg) : null;
const theme = customBg ? 'led-vogon' : bgArg || 'led-vogon';
if (!out || !/\.(mp4|png)$/i.test(out)) {
  console.error('node poster/render.mjs <вихід.mp4|вихід.png> [дані.json|-] [тема|фон.mp4]');
  process.exit(1);
}
const video = /\.mp4$/i.test(out);

const chrome =
  process.env.CHROME ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) throw new Error('Не знайдено Chrome — задайте змінну CHROME');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';

const matchJs = resolve(here, 'match.js');
if (dataFile) writeFileSync(matchJs, `window.MATCH = ${readFileSync(dataFile, 'utf8')};\n`);
else rmSync(matchJs, { force: true });

const tpl = resolve(here, 'templates', 'wide');
const themeDir = resolve(here, 'themes', theme);
if (!/^[a-z0-9-]+$/.test(theme) || !existsSync(themeDir)) throw new Error(`Немає теми «${theme}» у poster/themes/`);
const tmp = mkdtempSync(join(tmpdir(), 'poster-'));
try {
  // для відео — лише гравці й таблички на прозорому тлі (?overlay) у 1920×1080
  const shot = video ? join(tmp, 'overlay.png') : resolve(out);
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', ...(process.env.CI ? ['--no-sandbox'] : []), '--window-size=1600,900', '--virtual-time-budget=10000',
    `--force-device-scale-factor=${video ? 1.2 : 1}`,
    ...(video ? ['--default-background-color=00000000'] : []),
    `--screenshot=${shot}`, pathToFileURL(join(tpl, 'index.html')).href + `?theme=${theme}` + (video ? '&overlay' : ''),
  ], { stdio: 'inherit' });
  if (video) {
    execFileSync(ffmpeg, [
      '-loglevel', 'error', '-y', '-i', customBg || join(themeDir, 'bg.mp4'), '-i', shot,
      '-filter_complex', '[0:v]scale=1920:1080:flags=lanczos[b];[b][1:v]overlay=format=auto,format=yuv420p[v]',
      '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '20', '-preset', 'slow',
      '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', resolve(out),
    ], { stdio: 'inherit' });
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
  if (dataFile) rmSync(matchJs, { force: true });
}
