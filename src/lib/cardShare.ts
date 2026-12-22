import { CARD_H, CARD_STYLES, CARD_W, cardLetter, drawCard, type CardData } from './card';
import { plural } from './format';
import { levelByValue } from './levels';
import { href } from './router';

// Поділитися карткою гравця (#9): картинки трьох форматів, посилання з міткою мережі й текст-підпис.

export type ShareFormat = 'card' | 'post' | 'story';

export const FORMATS: { key: ShareFormat; label: string; w: number; h: number }[] = [
  { key: 'card', label: 'Картка', w: CARD_W, h: CARD_H },
  { key: 'post', label: 'Пост 4:5', w: 1080, h: 1350 },
  { key: 'story', label: 'Сторіс 9:16', w: 1080, h: 1920 },
];

/** Канали для аналітики: звідки прийшли за посиланням / як поділилися. */
export type ShareChannel = 'share' | 'download' | 'copy_img' | 'copy' | 'tg' | 'wa' | 'vb' | 'th' | 'fb' | 'x' | ShareFormat;

/** Посилання на профіль із міткою джерела: ?from=card&ch=… (аналітика переходів за мережами). */
export function profileShareUrl(playerId: string, ch: ShareChannel): string {
  return `${location.origin}${location.pathname}?from=card&ch=${ch}${href.player(playerId)}`;
}

/** Адреса сайту для підпису на картинці: «larindmitry.github.io/padel-lvl». */
export const siteLabel = () => `${location.host}${location.pathname}`.replace(/\/$/, '');

/** Підпис-заготовка: «Мій рівень у паделі — B, 82 бали. Оціни мене й дізнайся свій: …» */
export function shareCaption(d: CardData, own: boolean, surname: string): string {
  const code = levelByValue(d.category)?.code ?? '';
  const score = `${d.overall} ${plural(d.overall, ['бал', 'бали', 'балів'])}`;
  return own
    ? `Мій рівень у паделі — ${code}, ${score}. Оціни мене й дізнайся свій:`
    : `Рівень гравця ${surname} у паделі — ${code}, ${score}. Оціни й дізнайся свій:`;
}

/** Готове посилання «поділитися» для мереж, що приймають текст і адресу. */
export function networkLinks(playerId: string, caption: string): { ch: ShareChannel; label: string; url: string }[] {
  const u = (ch: ShareChannel) => profileShareUrl(playerId, ch);
  const e = encodeURIComponent;
  return [
    { ch: 'tg', label: 'Telegram', url: `https://t.me/share/url?url=${e(u('tg'))}&text=${e(caption)}` },
    { ch: 'wa', label: 'WhatsApp', url: `https://wa.me/?text=${e(`${caption} ${u('wa')}`)}` },
    { ch: 'vb', label: 'Viber', url: `viber://forward?text=${e(`${caption} ${u('vb')}`)}` },
    { ch: 'th', label: 'Threads', url: `https://www.threads.net/intent/post?text=${e(`${caption} ${u('th')}`)}` },
    { ch: 'fb', label: 'Facebook', url: `https://www.facebook.com/sharer/sharer.php?u=${e(u('fb'))}` },
    { ch: 'x', label: 'X', url: `https://x.com/intent/post?text=${e(caption)}&url=${e(u('x'))}` },
  ];
}

// ---------- Малювання ----------

/** Колір підсвітки фону — той самий, що світіння рамки категорії. */
const glowOf = (d: CardData) => CARD_STYLES[cardLetter(d.category)].glow;

async function cardCanvas(d: CardData): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas');
  await drawCard(c, d);
  return c;
}

/** QR-код на білому квадраті з полями (камера телефона читає впевнено). */
async function drawQr(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const pad = Math.round(size * 0.08);
  const cell = (size - pad * 2) / n;
  ctx.fillStyle = '#fff';
  roundRect(ctx, x, y, size, size, size * 0.08);
  ctx.fill();
  ctx.fillStyle = '#0f1b26';
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) ctx.fillRect(x + pad + c * cell, y + pad + r * cell, Math.ceil(cell), Math.ceil(cell));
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

/** Темний фон із підсвіткою кольору категорії за карткою. */
function background(ctx: CanvasRenderingContext2D, w: number, h: number, glow: string, cy: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0d1823');
  g.addColorStop(1, '#16283a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const r = ctx.createRadialGradient(w / 2, cy, 40, w / 2, cy, w * 0.75);
  r.addColorStop(0, glow);
  r.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = r;
  ctx.fillRect(0, 0, w, h);
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, opts: { weight?: number; color?: string; align?: CanvasTextAlign; spacing?: number } = {}) {
  ctx.font = `${opts.weight ?? 700} ${size}px Oswald, 'Arial Narrow', sans-serif`;
  ctx.fillStyle = opts.color ?? '#fff';
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${opts.spacing ?? 0}px`;
  ctx.fillText(s, x, y);
}

/** Картка з тінню, вписана в прямокутник по центру. */
function placeCard(ctx: CanvasRenderingContext2D, card: HTMLCanvasElement, cx: number, top: number, h: number) {
  const w = (h * CARD_W) / CARD_H;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.drawImage(card, cx - w / 2, top, w, h);
  ctx.restore();
}

/**
 * Намалювати картинку потрібного формату. QR веде на профіль гравця з міткою формату (ch=post|story),
 * бо в Instagram, Threads і TikTok посилання в картинці не клікаються.
 */
export async function renderShare(d: CardData, format: ShareFormat, playerId: string, own: boolean): Promise<HTMLCanvasElement> {
  const card = await cardCanvas(d);
  if (format === 'card') return card;
  const f = FORMATS.find((x) => x.key === format)!;
  const c = document.createElement('canvas');
  c.width = f.w;
  c.height = f.h;
  const ctx = c.getContext('2d')!;
  const title = own ? 'МІЙ РІВЕНЬ У ПАДЕЛІ' : 'РІВЕНЬ ГРАВЦЯ У ПАДЕЛІ';
  const url = profileShareUrl(playerId, format);

  if (format === 'story') {
    const cardTop = 300;
    const cardH = 1080;
    background(ctx, f.w, f.h, glowOf(d), cardTop + cardH / 2);
    text(ctx, title, f.w / 2, 190, 76, { spacing: 4 });
    text(ctx, 'PADEL LVL', f.w / 2, 252, 34, { weight: 500, color: '#c6f03a', spacing: 8 });
    placeCard(ctx, card, f.w / 2, cardTop, cardH);
    const qr = 250;
    const qy = 1490;
    await drawQr(ctx, url, f.w / 2 - qr / 2, qy, qr);
    text(ctx, 'ОЦІНИ СВІЙ РІВЕНЬ', f.w / 2, qy + qr + 78, 54, { spacing: 2 });
    text(ctx, siteLabel(), f.w / 2, qy + qr + 128, 30, { weight: 500, color: 'rgba(255,255,255,.7)' });
    return c;
  }

  // пост 4:5 — Instagram, Telegram, Facebook
  const cardTop = 150;
  const cardH = 960;
  background(ctx, f.w, f.h, glowOf(d), cardTop + cardH / 2);
  text(ctx, title, f.w / 2, 100, 58, { spacing: 3 });
  placeCard(ctx, card, f.w / 2, cardTop, cardH);
  const qr = 170;
  const qx = f.w - 70 - qr;
  const qy = f.h - 40 - qr;
  await drawQr(ctx, url, qx, qy, qr);
  text(ctx, 'ОЦІНИ СВІЙ РІВЕНЬ', 70, qy + 78, 50, { align: 'left', spacing: 2 });
  text(ctx, siteLabel(), 70, qy + 128, 30, { weight: 500, color: 'rgba(255,255,255,.7)', align: 'left' });
  return c;
}

export const toPng = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Не вдалося створити картинку'))), 'image/png'));

/** Ім'я файлу: padel-lvl-larin-story.png */
export function fileName(surname: string, format: ShareFormat): string {
  const slug = surname
    .toLowerCase()
    .replace(/['’ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return `padel-lvl-${slug || 'card'}-${format}.png`;
}
