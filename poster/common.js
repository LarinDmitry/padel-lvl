// Постер «Прогноз матчу» (#13): спільне для всіх шаблонів — буква рівня, шкали, радар, голоси.
// Дані матчу шаблон бере з window.MATCH (файл poster/match.js, який готує рендер),
// а якщо його немає — з прикладу poster/sample/match.js.
//
// MATCH = {
//   event: 'ТУРНІР · 21.12',                 // підзаголовок
//   asOf: 'Дані Padel LVL на 21.12, 20:15',   // момент, на який узято дані
//   votes: { a: 14, b: 9 },                   // голоси за перемогу
//   a: [гравець, гравець], b: [гравець, гравець], // перший у парі — лідер (стоїть ближче до краю)
// }
// гравець = {
//   surname, first,             // «Прізвище Ім'я»: перше слово — прізвище
//   level: 3.67 | null,         // рівень 1..9 (D..A): система → самооцінка → null
//   levelSrc: 'system' | 'self' | null,
//   skills: [6 чисел] | null,   // атака, захист, техніка, тактика, швидкість, психологія: оцінки інших → самооцінка → null
//   skillsSrc: 'others' | 'self' | null,
//   cut: 'https://…/cutouts/…webp',  // вирізане фото (прозорий фон)
// }
const DATA = window.MATCH;
const OPTS = new URLSearchParams(location.search);
if (OPTS.has('overlay')) document.documentElement.classList.add('overlay');
/** Тема фону: poster/themes/<тема>/ (bg.webp для PNG, bg.mp4 для відео). */
const THEME = /^[a-z0-9-]+$/.test(OPTS.get('theme') || '') ? OPTS.get('theme') : 'led-vogon';

const CODES = ['D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A'];
const SK = ['АТК', 'ЗАХ', 'ТЕХ', 'ТАК', 'ШВД', 'ПСХ'];
const SK_FULL = ['Атака', 'Захист', 'Техніка', 'Тактика', 'Швидкість', 'Психологія'];
const COL = { a: '#39b4ff', b: '#ff4a2e' };

/** Буква рівня: округлення до найближчої ступені, як у сервісі. */
const code = (lv) => (lv == null ? null : CODES[Math.min(9, Math.max(1, Math.round(lv))) - 1]);
const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ','));
const word = (n) =>
  n % 10 === 1 && n % 100 !== 11 ? 'голос' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'голоси' : 'голосів';

function votes() {
  const { a, b } = DATA.votes, t = a + b;
  const pa = t ? Math.round((a / t) * 100) : 50;
  return { a, b, t, pa, pb: 100 - pa };
}

/** Навички пари — середнє наявних оцінок гравців пари (у кого немає — не враховуємо). */
function pairAvg(pair) {
  return SK.map((_, i) => {
    const vals = pair.map((p) => (p.skills ? p.skills[i] : null)).filter((v) => v != null);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  });
}

/** Дрібна позначка джерела даних: «самооцінка» / «оцінок ще немає». */
function srcNote(p) {
  if (p.inBase === false) return 'немає в Padel LVL';
  const c = code(p.level);
  const lv = !c ? 'оцінок ще немає' : p.levelSrc === 'self' ? 'самооцінка' : '';
  const sk = p.skills && p.skillsSrc === 'self' ? 'навички — самооцінка' : '';
  return [lv, sk].filter(Boolean).join(' · ');
}

/** Силует-заглушка: гравця немає в базі або в нього немає вирізаного фото. */
const SILHOUETTE = '../../assets/silhouette.webp';
const photo = (p) => p.cut || SILHOUETTE;

/** Ім'я на табличці: нік (@…) без великих літер; довге — дрібніше, щоб влізло. */
/** Текст у HTML: імена й ніки приходять від людей (нік у /match — будь-який). */
const escHtml = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function nameHtml(p, size, fit) {
  const nick = p.surname.startsWith('@');
  const fs = p.surname.length > fit ? Math.max(14, Math.floor((size * fit) / p.surname.length)) : size;
  return `<div class="name${nick ? ' nick' : ''}" style="font-size:${fs}px">${escHtml(p.surname)}</div>`;
}

function badge(p) {
  const c = code(p.level);
  return `<div class="badge ${c ? c[0] : 'none'}">${c ?? '—'}</div>`;
}

function bars(p) {
  return SK.map((k, i) => {
    const v = p.skills ? p.skills[i] : null;
    return v == null
      ? `<div class="stat"><span>${k}</span><div class="bar empty"></div><span class="val none">—</span></div>`
      : `<div class="stat"><span>${k}</span><div class="bar"><i style="width:${v * 10}%"></i></div><span class="val">${fmt(v)}</span></div>`;
  }).join('');
}

/** Радар SVG. series: [{ vals, color }]; без даних — прочерк у центрі. */
function radar(size, R, series, labels = SK_FULL, fontSize = 14) {
  const c = size / 2;
  const pt = (i, r) => { const a = -Math.PI / 2 + (i * Math.PI * 2) / 6; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; };
  let s = '';
  for (const k of [0.25, 0.5, 0.75, 1]) s += `<polygon points="${SK.map((_, i) => pt(i, R * k).join(',')).join(' ')}" fill="none" stroke="rgba(233,199,154,.2)"/>`;
  SK.forEach((_, i) => { const [x, y] = pt(i, R); s += `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="rgba(233,199,154,.2)"/>`; });
  for (const { vals, color } of series) {
    if (vals.every((v) => v == null)) continue;
    s += `<polygon points="${vals.map((v, i) => pt(i, R * ((v ?? 0) / 10)).join(',')).join(' ')}" fill="${color}" fill-opacity=".25" stroke="${color}" stroke-width="${Math.max(2, size / 110)}" stroke-linejoin="round"/>`;
  }
  if (series.every(({ vals }) => vals.every((v) => v == null)))
    s += `<text x="${c}" y="${c + 6}" text-anchor="middle" font-family="Oswald" font-weight="700" font-size="${fontSize + 4}" fill="#7b6a5a">—</text>`;
  if (labels)
    labels.forEach((t, i) => {
      const [x, y] = pt(i, R + fontSize + 4);
      s += `<text x="${x}" y="${y + fontSize / 3}" text-anchor="middle" font-family="Oswald" font-weight="500" font-size="${fontSize}" fill="#d8bf98" letter-spacing="1">${t}</text>`;
    });
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${s}</svg>`;
}

/** Іскри (фіксоване зерно — однаковий результат щоразу). */
function embers(w, h, n, yFrom = 0.4) {
  let seed = 42; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = h * yFrom + rnd() * h * (1 - yFrom), r = 0.8 + rnd() * 2.4, o = 0.25 + rnd() * 0.6;
    s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${rnd() > 0.5 ? '#ffd35a' : '#ff7a1c'}" opacity="${o}"/>`;
  }
  return `<svg class="embers" width="${w}" height="${h}">${s}</svg>`;
}

/** SVG-фільтр, що прибирає напівпрозорі краї вирізаних фото (інакше світіння обводить прямокутник). */
const CUT_FILTER = `<svg width="0" height="0" style="position:absolute"><filter id="cut"><feComponentTransfer><feFuncA type="linear" slope="1.6" intercept="-0.45"/></feComponentTransfer></filter></svg>`;

const $ = (id) => document.getElementById(id);

/** Сигнал рендеру: усі фото завантажено. */
function whenImagesReady(cb) {
  const imgs = [...document.images];
  Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))).then(() => {
    document.body.dataset.ready = '1';
    cb && cb();
  });
}
