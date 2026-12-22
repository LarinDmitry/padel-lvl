// Стиснення фото в браузері: квадрат 400×400, WebP (або JPEG, якщо браузер не вміє кодувати WebP).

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
