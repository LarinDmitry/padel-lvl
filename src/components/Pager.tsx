/** Номера страниц: первые 3, соседние с текущей, последние 3; разрывы — «…». */
export function pageItems(current: number, total: number): Array<number | 'gap'> {
  const keep = new Set<number>();
  for (const n of [1, 2, 3, current - 1, current, current + 1, total - 2, total - 1, total]) {
    if (n >= 1 && n <= total) keep.add(n);
  }
  const sorted = [...keep].sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

export function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (total <= 1) return null;
  return (
    <nav className="pager" aria-label="Сторінки">
      <button disabled={page === 1} onClick={() => onChange(page - 1)} aria-label="Попередня сторінка">
        ‹
      </button>
      {pageItems(page, total).map((n, i) =>
        n === 'gap' ? (
          <span key={`gap${i}`} className="pager__gap">
            …
          </span>
        ) : (
          <button key={n} className={n === page ? 'active' : ''} onClick={() => onChange(n)} aria-current={n === page ? 'page' : undefined}>
            {n}
          </button>
        ),
      )}
      <button disabled={page === total} onClick={() => onChange(page + 1)} aria-label="Наступна сторінка">
        ›
      </button>
    </nav>
  );
}
