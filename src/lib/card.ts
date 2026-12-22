// Картка гравця (ідея 7, issue #7): конфігурація стилів і малювання на canvas 1061×1482.
// Цифри рахує база (player_card_calc / player_cards) — тут лише вигляд.
import '@fontsource/oswald/cyrillic-500.css';
import '@fontsource/oswald/cyrillic-700.css';
import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/latin-700.css';
import courtUrl from '../assets/cards/frames/court.webp';
import crystalUrl from '../assets/cards/frames/crystal.webp';
import diamondUrl from '../assets/cards/frames/diamond.webp';
import pixelUrl from '../assets/cards/frames/pixel.webp';
import { flagSvg } from './countries';
import { levelByValue } from './levels';
import type { SkillKey } from './skills';

export const CARD_W = 1061;
export const CARD_H = 1482;

export type CardLetter = 'A' | 'B' | 'C' | 'D';

/** Буква категорії за індексом рівня 1..9: D, D+ → D; C−…C+ → C; B−…B+ → B; A → A. */
export function cardLetter(category: number): CardLetter {
  return category <= 2 ? 'D' : category <= 5 ? 'C' : category <= 8 ? 'B' : 'A';
}

interface Badge {
  /** fill — шестикутник із заливкою; line — лише контур (A). */
  kind: 'fill' | 'line';
  fill?: [number, string][];
  rim?: [string, string];
  line?: [number, string][];
  glow: string;
  ink: string;
  inkShadow: string;
}

interface CardStyle {
  frame: string;
  /** Смуга з прізвищем: [верх, низ] у px рамки. */
  band: [number, number];
  /** Блок навичок: [верх, низ]. */
  stats: [number, number];
  /** Ліва колонка: [x1, x2, верх]. */
  left: [number, number, number];
  /** Градієнт тексту: напрям і зупинки. */
  accent: { dir: 'v' | 'h'; stops: [number, string][] };
  glow: string;
  label: string;
  badge: Badge;
}

// Буква категорії → рамка й кольори. Набір остаточний (рішення 19.12.2026).
export const CARD_STYLES: Record<CardLetter, CardStyle> = {
  A: {
    frame: diamondUrl, band: [776, 884], stats: [889, 1265], left: [100, 335, 135],
    accent: { dir: 'v', stops: [[0, '#ffffff'], [0.5, '#e6f1ff'], [1, '#9cc4ff']] },
    glow: 'rgba(170,210,255,.7)', label: '#cfe3ff',
    badge: {
      kind: 'line', line: [[0, '#ffffff'], [0.3, '#cfe6ff'], [0.5, '#f6e9ff'], [0.7, '#9cc4ff'], [1, '#ffffff']],
      glow: 'rgba(170,210,255,.8)', ink: '#ffffff', inkShadow: 'rgba(170,210,255,.9)',
    },
  },
  B: {
    frame: pixelUrl, band: [786, 905], stats: [910, 1275], left: [100, 335, 140],
    accent: { dir: 'h', stops: [[0, '#7ff6ea'], [0.45, '#ffffff'], [1, '#e7a6ff']] },
    glow: 'rgba(196,120,255,.7)', label: '#9fe9e4',
    badge: {
      kind: 'fill', fill: [[0, '#e7a6ff'], [0.55, '#9b30ff'], [1, '#4b0c99']], rim: ['#d6fffb', '#3fd9c9'],
      glow: 'rgba(196,120,255,.7)', ink: '#ffffff', inkShadow: 'rgba(0,0,0,.45)',
    },
  },
  C: {
    frame: crystalUrl, band: [756, 873], stats: [878, 1250], left: [100, 335, 135],
    accent: { dir: 'v', stops: [[0, '#fff6cf'], [0.55, '#f3cf6a'], [1, '#c9952f']] },
    glow: 'rgba(255,214,110,.55)', label: '#cfe0ff',
    badge: {
      kind: 'fill', fill: [[0, '#7fd0ff'], [0.55, '#1e63ff'], [1, '#0b2a8a']], rim: ['#fff1b8', '#e0a83a'],
      glow: 'rgba(255,214,110,.55)', ink: '#ffffff', inkShadow: 'rgba(0,0,0,.45)',
    },
  },
  D: {
    frame: courtUrl, band: [763, 889], stats: [894, 1255], left: [100, 335, 135],
    accent: { dir: 'v', stops: [[0, '#ffffff'], [0.6, '#e9ff8a'], [1, '#c6f03a']] },
    glow: 'rgba(198,240,58,.6)', label: '#bfe3ff',
    badge: {
      kind: 'fill', fill: [[0, '#f4ffb0'], [0.5, '#c6f03a'], [1, '#6f9600']], rim: ['#ffffff', '#9fb3c4'],
      glow: 'rgba(198,240,58,.65)', ink: '#122600', inkShadow: 'rgba(255,255,255,.45)',
    },
  },
};

export const CARD_SKILLS: { key: SkillKey; label: string }[] = [
  { key: 'attack', label: 'АТК' },
  { key: 'defense', label: 'ЗАХ' },
  { key: 'technique', label: 'ТЕХ' },
  { key: 'tactics', label: 'ТКТ' }, // не «ТАК» — читається як «так» (TEXTS-05)
  { key: 'speed', label: 'ШВД' },
  { key: 'mental', label: 'ПСХ' },
];

/** Що потрібно, щоб намалювати картку (знімок із бази або попередній перегляд). */
export interface CardData {
  category: number;
  overall: number;
  skills: Partial<Record<SkillKey, number | null>> | null;
  surname: string;
  country: string;
  photo_url: string;
  photo_cutout: boolean;
  photo_x: number;
  photo_y: number;
  photo_scale: number;
}

// ---------- Ресурси (кешуються на час сесії) ----------

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement> {
  const key = `${cors ? 'c' : 'n'}:${src}`;
  let p = images.get(key);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      if (cors) img.crossOrigin = 'anonymous'; // інакше canvas «забрудниться» і картинку не можна буде зберегти
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не вдалося завантажити зображення'));
      img.src = src;
    });
    p.catch(() => images.delete(key));
    images.set(key, p);
  }
  return p;
}

async function loadFlag(code: string): Promise<HTMLImageElement | null> {
  const key = `flag:${code}`;
  let p = images.get(key);
  if (!p) {
    p = flagSvg(code).then((svg) => {
      if (!svg) throw new Error('Немає прапора');
      return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, false);
    });
    images.set(key, p);
  }
  return p.catch(() => null);
}

let fontsReady: Promise<unknown> | null = null;
function loadFonts() {
  fontsReady ??= Promise.all([
    document.fonts.load('700 100px Oswald', 'ЛАРІН 0123456789'),
    document.fonts.load('500 46px Oswald', 'АТКЗХ'),
  ]).catch(() => undefined);
  return fontsReady;
}

/** Підвантажити все для картки наперед (рамка, шрифти, фото, прапор). */
export function preloadCard(d: CardData) {
  void loadImage(CARD_STYLES[cardLetter(d.category)].frame, false).catch(() => undefined);
  void loadImage(d.photo_url, true).catch(() => undefined);
  void loadFlag(d.country);
  void loadFonts();
}

// ---------- Малювання ----------

function gradient(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a: CardStyle['accent']) {
  const g = a.dir === 'v' ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0);
  for (const [o, c] of a.stops) g.addColorStop(o, c);
  return g;
}

/** Текст із розрядкою (letterSpacing у canvas підтримують не всі браузери). */
function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number) {
  return [...text].reduce((w, ch) => w + ctx.measureText(ch).width, 0) + spacing * Math.max(0, [...text].length - 1);
}
function fillSpaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function hexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  // ті самі пропорції, що в прототипі: (25%,3%) (75%,3%) (100%,50%) (75%,97%) (25%,97%) (0,50%)
  const s = size / 116;
  const pts: [number, number][] = [
    [29, 3.5], [87, 3.5], [113, 58], [87, 112.5], [29, 112.5], [3, 58],
  ];
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const px = cx + (x - 58) * s;
    const py = cy + (y - 58) * s;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function drawBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, category: number, b: Badge) {
  const size = 116;
  ctx.save();
  ctx.lineJoin = 'round';
  if (b.kind === 'fill') {
    ctx.shadowColor = b.glow;
    ctx.shadowBlur = 22;
    const rim = ctx.createLinearGradient(0, cy - size / 2, 0, cy + size / 2);
    rim.addColorStop(0, b.rim![0]);
    rim.addColorStop(1, b.rim![1]);
    hexPath(ctx, cx, cy, size);
    ctx.fillStyle = rim;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    const fill = ctx.createRadialGradient(cx - size * 0.12, cy - size * 0.2, 2, cx, cy, size * 0.62);
    for (const [o, c] of b.fill!) fill.addColorStop(o, c);
    hexPath(ctx, cx, cy, size - 12);
    ctx.fillStyle = fill;
    ctx.fill();
  } else {
    ctx.shadowColor = b.glow;
    ctx.shadowBlur = 14;
    const line = ctx.createLinearGradient(cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2);
    for (const [o, c] of b.line!) line.addColorStop(o, c);
    hexPath(ctx, cx, cy, size);
    ctx.strokeStyle = line;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    hexPath(ctx, cx, cy, size * 0.86);
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();

  // буква великим шрифтом, знак — маленький угорі праворуч (типографський мінус)
  const code = levelByValue(category)?.code ?? '?';
  const letter = code[0];
  const sign = code[1] === '-' ? '−' : code[1] === '+' ? '+' : '';
  ctx.save();
  ctx.font = '700 72px Oswald, "Arial Narrow", sans-serif';
  ctx.textBaseline = 'alphabetic';
  const lw = ctx.measureText(letter).width;
  ctx.font = '700 40px Oswald, "Arial Narrow", sans-serif';
  const sw = sign ? ctx.measureText(sign).width + 1 : 0;
  const x0 = cx - (lw + sw) / 2;
  const base = cy + 26;
  ctx.fillStyle = b.ink;
  ctx.shadowColor = b.inkShadow;
  ctx.shadowBlur = b.kind === 'line' ? 12 : 6;
  ctx.shadowOffsetY = b.kind === 'line' ? 0 : 2;
  ctx.font = '700 72px Oswald, "Arial Narrow", sans-serif';
  ctx.fillText(letter, x0, base);
  if (sign) {
    ctx.font = '700 40px Oswald, "Arial Narrow", sans-serif';
    ctx.fillText(sign, x0 + lw + 1, base - 34);
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement, d: CardData, photoH: number) {
  const layer = document.createElement('canvas');
  layer.width = CARD_W;
  layer.height = photoH;
  const l = layer.getContext('2d')!;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  let w: number;
  let h: number;
  if (d.photo_cutout) {
    // фігура: голова біля верхнього краю, низ ховається під смугу з прізвищем
    const k = Math.min(700 / iw, (photoH - 70) / ih) * d.photo_scale;
    w = iw * k;
    h = ih * k;
  } else {
    // запасний варіант — квадратний аватар (як у прототипі)
    w = h = 660 * d.photo_scale;
  }
  const cx = 650 + d.photo_x * 320;
  const bottom = photoH + 10 + d.photo_y * 320;
  l.drawImage(img, cx - w / 2, bottom - h, w, h);
  // м'яко ховаємо низ (і боки для аватара з фоном)
  l.globalCompositeOperation = 'destination-in';
  const v = l.createLinearGradient(0, 0, 0, photoH);
  v.addColorStop(0, '#000');
  v.addColorStop(Math.max(0, (photoH - 90) / photoH), '#000');
  v.addColorStop(1, 'rgba(0,0,0,0)');
  l.fillStyle = v;
  l.fillRect(0, 0, CARD_W, photoH);
  if (!d.photo_cutout) {
    const x0 = cx - w / 2;
    const hgr = l.createLinearGradient(x0, 0, x0 + w, 0);
    hgr.addColorStop(0, 'rgba(0,0,0,0)');
    hgr.addColorStop(0.14, '#000');
    hgr.addColorStop(0.86, '#000');
    hgr.addColorStop(1, 'rgba(0,0,0,0)');
    l.fillStyle = hgr;
    l.fillRect(0, 0, CARD_W, photoH);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

/** Намалювати картку на canvas (розмір canvas — CARD_W×CARD_H). */
export async function drawCard(canvas: HTMLCanvasElement, d: CardData): Promise<void> {
  const st = CARD_STYLES[cardLetter(d.category)];
  const [frame, photo, flag] = await Promise.all([
    loadImage(st.frame, false),
    loadImage(d.photo_url, true).catch(() => null),
    loadFlag(d.country),
    loadFonts(),
  ]);
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.drawImage(frame, 0, 0, CARD_W, CARD_H);

  const [bandTop, bandBottom] = st.band;
  const [statsTop, statsBottom] = st.stats;
  const [lx1, lx2, ly] = st.left;
  if (photo) drawPhoto(ctx, photo, d, bandTop + 40);

  // ліва колонка: загальний бал, значок категорії, прапор
  const colX = (lx1 + lx2) / 2;
  ctx.save();
  ctx.font = '700 168px Oswald, "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const ovrBase = ly + 150;
  ctx.fillStyle = gradient(ctx, lx1, ly, lx2 - lx1, 150, st.accent);
  ctx.shadowColor = st.glow;
  ctx.shadowBlur = 20;
  ctx.fillText(String(d.overall), colX, ovrBase);
  ctx.restore();

  const badgeCy = ovrBase + 30 + 58;
  drawBadge(ctx, colX, badgeCy, d.category, st.badge);

  const fy = badgeCy + 58 + 30;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, colX - 48, fy, 96, 64, 6);
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, colX - 46, fy + 2, 92, 60, 5);
  ctx.clip();
  if (flag) {
    // 4:3 → 3:2: обрізаємо верх і низ
    const sh = (640 * 2) / 3;
    ctx.drawImage(flag, 0, (480 - sh) / 2, 640, sh, colX - 46, fy + 2, 92, 60);
  } else {
    ctx.fillStyle = '#334';
    ctx.fill();
  }
  ctx.restore();

  // прізвище: великими літерами, зменшуємо шрифт, якщо довге
  const name = d.surname.toUpperCase();
  const maxW = CARD_W - 92 - 96 - 40;
  let size = 96;
  let spacing = 6;
  ctx.save();
  for (;;) {
    ctx.font = `700 ${size}px Oswald, "Arial Narrow", sans-serif`;
    if (spacedWidth(ctx, name, spacing) <= maxW || size <= 48) break;
    size -= 4;
    spacing = Math.max(2, spacing - 0.5);
  }
  const nw = spacedWidth(ctx, name, spacing);
  const nx = 92 + (CARD_W - 92 - 96 - nw) / 2;
  const ny = (bandTop + bandBottom) / 2 + size * 0.36;
  ctx.fillStyle = gradient(ctx, nx, ny - size * 0.72, nw, size * 0.72, st.accent);
  ctx.shadowColor = st.glow;
  ctx.shadowBlur = 20;
  ctx.textBaseline = 'alphabetic';
  fillSpaced(ctx, name, nx, ny, spacing);
  ctx.restore();

  // навички: дві колонки по три
  const statsH = statsBottom - statsTop;
  const colW = (CARD_W - 192) / 2;
  CARD_SKILLS.forEach(({ key, label }, i) => {
    const col = i < 3 ? 0 : 1;
    const row = i % 3;
    const cx = 96 + colW * col + colW / 2;
    const cy = statsTop + (statsH * (row + 1)) / 4;
    const left = cx - 130;
    const v = d.skills?.[key];
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 66px Oswald, "Arial Narrow", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = gradient(ctx, left, cy - 50, 96, 50, st.accent);
    ctx.fillText(v == null ? '—' : String(v), left + 96, cy + 23);
    ctx.font = '500 46px Oswald, "Arial Narrow", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = st.label;
    fillSpaced(ctx, label, left + 114, cy + 23, 2);
    ctx.restore();
  });
}
