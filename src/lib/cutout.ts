// Підготовка вирізаного фото, виправленого вручну (PNG / WebP із прозорістю), до завантаження.
// Так само, як автоматичне вирізання (.github/cutout/cutout.py): обрізати по фігурі, довша сторона ≤ 1100 px, WebP.

const MAX_SIDE = 1100;
const ALPHA_CUT = 12; // прозорість нижче — вважаємо фоном (як у cutout.py)
const MIN_TRANSPARENT = 0.02; // частка прозорих пікселів, нижче — фон не прибрано
export const CUTOUT_MIN_HEIGHT = 600; // нижче — на постері й картці може бути нечітко
const MAX_BYTES = 2 * 1024 * 1024; // ліміт бакета cutouts

export interface PreparedCutout {
  blob: Blob;
  width: number;
  height: number;
}

export async function prepareCutout(file: File): Promise<PreparedCutout> {
  if (!/^image\/(png|webp)$/.test(file.type)) throw new Error('Потрібен PNG або WebP із прозорим фоном');
  const bmp = await createImageBitmap(file);
  const src = document.createElement('canvas');
  src.width = bmp.width;
  src.height = bmp.height;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(bmp, 0, 0);
  const { data } = sctx.getImageData(0, 0, bmp.width, bmp.height);

  let x0 = bmp.width, y0 = bmp.height, x1 = -1, y1 = -1, clear = 0;
  for (let y = 0; y < bmp.height; y++)
    for (let x = 0; x < bmp.width; x++) {
      const a = data[(y * bmp.width + x) * 4 + 3];
      if (a < 250) clear++;
      if (a > ALPHA_CUT) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  if (x1 < 0) throw new Error('На зображенні немає фігури — воно повністю прозоре');
  if (clear / (bmp.width * bmp.height) < MIN_TRANSPARENT)
    throw new Error('Фон не прозорий: приберіть фон і збережіть PNG із прозорістю');

  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const k = Math.min(1, MAX_SIDE / Math.max(cw, ch));
  const out = document.createElement('canvas');
  out.width = Math.round(cw * k);
  out.height = Math.round(ch * k);
  const octx = out.getContext('2d')!;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, x0, y0, cw, ch, 0, 0, out.width, out.height);

  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/webp', 0.9));
  if (!blob || blob.type !== 'image/webp') throw new Error('Браузер не вміє зберігати WebP — спробуйте Chrome');
  if (blob.size > MAX_BYTES) throw new Error('Файл завеликий навіть після стиснення (понад 2 МБ)');
  return { blob, width: out.width, height: out.height };
}

/** Зберегти зображення за посиланням як PNG — для ручного виправлення вирізаного фото в графічному редакторі. */
export async function downloadAsPng(url: string, name: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Не вдалося завантажити зображення');
  const bmp = await createImageBitmap(await res.blob());
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!png) throw new Error('Не вдалося підготувати PNG');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(png);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
