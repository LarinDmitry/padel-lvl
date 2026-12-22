import { canvasToPhoto, PHOTO_SIZE } from '../lib/image';
import { useEffect, useRef, useState } from 'react';

// Квадратне обрізання фото: перетягування + масштаб. На виході аватар 400×400 і, окремо,
// ширший кадр навколо обличчя (голова й плечі, до 1400 px) — з нього вирізається фон для картки гравця.

const VIEW = 280;
const OUT = PHOTO_SIZE; // аватар показується максимум 132px, 400px вистачає із запасом для ретини

interface Props {
  source: Blob;
  onDone: (blob: Blob, cardSource: Blob | null) => void;
  onCancel: () => void;
}

export function PhotoCropper({ source, onDone, onCancel }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  // файл не відкрився як зображення (PDF, HEIC тощо) — пояснення замість порожнього кола назавжди (PROFILE-NEW-05)
  const [broken, setBroken] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; k: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(source);
    const image = new Image();
    setBroken(false);
    setImg(null);
    image.onerror = () => setBroken(true);
    image.onload = () => {
      setImg(image);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [source]);

  // Базовий масштаб: коротка сторона зображення заповнює квадрат.
  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const scale = base * zoom;

  const clamp = (o: { x: number; y: number }) => {
    if (!img) return o;
    const maxX = Math.max(0, (img.naturalWidth * scale - VIEW) / 2);
    const maxY = Math.max(0, (img.naturalHeight * scale - VIEW) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, o.x)), y: Math.min(maxY, Math.max(-maxY, o.y)) };
  };

  useEffect(() => {
    setOffset((o) => clamp(o));
  }, [zoom, img]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, VIEW, VIEW);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (VIEW - w) / 2 + offset.x, (VIEW - h) / 2 + offset.y, w, h);
  }, [img, scale, offset]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    // полотно на низьких екранах показується меншим за 280 px (LAYOUT-06) — переводимо рух пальця в пікселі полотна
    const w = (e.currentTarget as HTMLElement).getBoundingClientRect().width || VIEW;
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, k: VIEW / w };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const d = drag.current;
    setOffset(clamp({ x: d.ox + (e.clientX - d.x) * d.k, y: d.oy + (e.clientY - d.y) * d.k }));
  };
  const onPointerUp = () => (drag.current = null);

  const save = () => {
    if (!img) return;
    const out = document.createElement('canvas');
    out.width = out.height = OUT;
    const ctx = out.getContext('2d')!;
    const k = OUT / VIEW;
    const w = img.naturalWidth * scale * k;
    const h = img.naturalHeight * scale * k;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(img, (OUT - w) / 2 + offset.x * k, (OUT - h) / 2 + offset.y * k, w, h);
    void Promise.all([canvasToPhoto(out), cardSource(img, scale, offset).catch(() => null)]).then(([b, src]) => onDone(b, src));
  };

  return (
    <div className="cropper">
      <canvas
        ref={canvasRef}
        width={VIEW}
        height={VIEW}
        className="cropper__canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <div className="cropper__side">
      <label className="cropper__zoom">
        Масштаб
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
      </label>
      {broken ? (
        <p className="error small">Не вдалося відкрити файл як зображення. Оберіть фото у форматі JPG або PNG.</p>
      ) : !img ? (
        <p className="hint" aria-live="polite">Відкриваємо фото…</p>
      ) : (
        <p className="hint">Перетягніть фото, щоб обличчя було по центру.</p>
      )}
      <div className="row gap">
        <button type="button" className="btn btn--primary" onClick={save} disabled={!img}>
          Готово
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Скасувати
        </button>
      </div>
      </div>
    </div>
  );
}

const CARD_SRC_MAX = 1400;

/** Кадр для картки: вибраний квадрат розширюємо вбік і вниз (плечі), трохи вгору — і зменшуємо до 1400 px. */
function cardSource(img: HTMLImageElement, scale: number, offset: { x: number; y: number }): Promise<Blob | null> {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const x0 = (VIEW - iw * scale) / 2 + offset.x;
  const y0 = (VIEW - ih * scale) / 2 + offset.y;
  const side = VIEW / scale;
  const sx = -x0 / scale;
  const sy = -y0 / scale;
  const cx = sx + side / 2;
  const left = Math.max(0, cx - side * 1.1);
  const right = Math.min(iw, cx + side * 1.1);
  const top = Math.max(0, sy - side * 0.35);
  const bottom = Math.min(ih, sy + side * 2.6);
  const w = right - left;
  const h = bottom - top;
  if (w < 50 || h < 50) return Promise.resolve(null);
  const k = Math.min(1, CARD_SRC_MAX / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, left, top, w, h, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9));
}
