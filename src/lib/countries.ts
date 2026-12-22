// Прапор країни на картці гравця. Вибору країни в профілі немає: усі гравці з України (country = 'UA').
// Прапор — з набору flag-icons (MIT), SVG 4:3.

const FLAGS: Record<string, string> = {
  UA:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><g fill-rule="evenodd" stroke-width="1pt">' +
    '<path fill="#0057b8" d="M0 0h640v240H0z"/><path fill="gold" d="M0 240h640v240H0z"/></g></svg>',
};

/** SVG прапора з явними розмірами (без них Firefox не малює SVG на canvas). */
export async function flagSvg(code: string): Promise<string | null> {
  const svg = FLAGS[code.toUpperCase()];
  return svg ? svg.replace('<svg ', '<svg width="640" height="480" ') : null;
}
