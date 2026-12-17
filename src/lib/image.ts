// Сжатие фото в браузере: квадрат 400×400, WebP (или JPEG, если браузер не умеет кодировать WebP).

export const PHOTO_SIZE = 400;

export function canvasToPhoto(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b && b.type === 'image/webp') return resolve(b);
        canvas.toBlob((j) => (j ? resolve(j) : reject(new Error('Не вдалося стиснути фото'))), 'image/jpeg', 0.85);
      },
      'image/webp',
      0.82,
    );
  });
}

/** Перекодировать уже загруженное фото по URL: центр-кроп в квадрат и уменьшение. */
export async function recompressPhoto(url: string): Promise<Blob> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Фото недоступне (${res.status})`);
  const bmp = await createImageBitmap(await res.blob());
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(PHOTO_SIZE, side);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvasToPhoto(canvas);
}
