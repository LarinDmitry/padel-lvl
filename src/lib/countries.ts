// Країни для поля профілю «Країна» й прапора на картці. Прапори — набір flag-icons (MIT), SVG 4:3,
// кожен окремим файлом, вантажиться лише потрібний.

const flagFiles = import.meta.glob('/node_modules/flag-icons/flags/4x3/*.svg', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>;

const flagPath = (code: string) => `/node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`;

/** Коди країн (ISO 3166-1, дві літери), для яких є прапор. */
export const COUNTRY_CODES: string[] = Object.keys(flagFiles)
  .map((p) => p.split('/').pop()!.replace('.svg', ''))
  .filter((c) => /^[a-z]{2}$/.test(c))
  .map((c) => c.toUpperCase());

let names: Intl.DisplayNames | null = null;
export function countryName(code: string): string {
  try {
    names ??= new Intl.DisplayNames(['uk'], { type: 'region' });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Варіанти для списку: Україна першою, далі за абеткою. */
export function countryOptions(): { code: string; name: string }[] {
  const rest = COUNTRY_CODES.filter((c) => c !== 'UA' && countryName(c) !== c)
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  return [{ code: 'UA', name: countryName('UA') }, ...rest];
}

/** SVG прапора з явними розмірами (без них Firefox не малює SVG на canvas). */
export async function flagSvg(code: string): Promise<string | null> {
  const loader = flagFiles[flagPath(code)];
  if (!loader) return null;
  const svg = await loader();
  return svg.replace('<svg ', '<svg width="640" height="480" ');
}
