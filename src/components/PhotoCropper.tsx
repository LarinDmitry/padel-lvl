import { canvasToPhoto, PHOTO_SIZE } from '../lib/image';
import { useEffect, useRef, useState } from 'react';

// Квадратная обрезка фото: перетаскивание + масштаб. На выходе JPEG 512×512.

const VIEW = 280;
const OUT = PHOTO_SIZE; // аватар показывается максимум 132px, 400px хватает с запасом для ретины

interface Props {
  source: Blob;
  onDone: (blob: Blob) => void;
  onCancel: () => void;
}

export function PhotoCropper({ source, onDone, onCancel }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(source);
    const image = new Image();
    image.onload = () => {
      setImg(image);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [source]);

  // Базовый масштаб: короткая сторона изображения заполняет квадрат.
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
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const d = drag.current;
    setOffset(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }));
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
    void canvasToPhoto(out).then(onDone);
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
      <label className="cropper__zoom">
        Масштаб
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
      </label>
      <p className="hint">Перетягніть фото, щоб обличчя було по центру.</p>
      <div className="row gap">
        <button type="button" className="btn btn--primary" onClick={save} disabled={!img}>
          Готово
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Скасувати
        </button>
      </div>
    </div>
  );
}
