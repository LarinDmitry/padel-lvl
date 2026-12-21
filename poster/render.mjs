// Рендер постера в PNG через headless Chrome.
//   node poster/render.mjs <шаблон: faceoff|wide> <вихід.png> [дані.json]
// Без файлу даних — приклад poster/sample/match.js. З файлом — він стає poster/match.js (у .gitignore).
// Chrome: змінна CHROME або стандартний шлях (Windows / Linux GitHub Actions).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SIZES = { faceoff: [1080, 1350], wide: [1600, 900] };
const here = dirname(fileURLToPath(import.meta.url));
const [tpl, out, dataFile] = process.argv.slice(2);
if (!SIZES[tpl] || !out) {
  console.error('node poster/render.mjs <faceoff|wide> <вихід.png> [дані.json]');
  process.exit(1);
}

const chrome =
  process.env.CHROME ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) throw new Error('Не знайдено Chrome — задайте змінну CHROME');

const matchJs = resolve(here, 'match.js');
if (dataFile) writeFileSync(matchJs, `window.MATCH = ${readFileSync(dataFile, 'utf8')};\n`);
else rmSync(matchJs, { force: true });

const [w, h] = SIZES[tpl];
const page = pathToFileURL(resolve(here, 'templates', tpl, 'index.html')).href;
execFileSync(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
  `--window-size=${w},${h}`, '--virtual-time-budget=10000', `--screenshot=${resolve(out)}`, page,
], { stdio: 'inherit' });
if (dataFile) rmSync(matchJs, { force: true });
