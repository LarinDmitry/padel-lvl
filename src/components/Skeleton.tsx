import { href } from '../lib/router';

// Каркаси завантаження (GUEST-UI-04): поки дані йдуть, видно форму сторінки, а не порожній екран з одним рядком.

/** Рядки таблиці гравців. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="table-wrap skeleton" aria-busy="true" aria-label="Завантаження списку гравців">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton__row">
          <span className="skeleton__dot" />
          <span className="skeleton__lines">
            <span className="skeleton__bar" style={{ width: `${45 + ((i * 17) % 30)}%` }} />
            <span className="skeleton__bar skeleton__bar--thin" style={{ width: '25%' }} />
          </span>
          <span className="skeleton__pill" />
        </div>
      ))}
    </div>
  );
}

/** Шапка картки гравця. */
export function PlayerSkeleton() {
  return (
    <div className="page player-page" aria-busy="true" aria-label="Завантаження картки гравця">
      <a href={href.players()} className="back">
        ← Усі гравці
      </a>
      <div className="card skeleton skeleton__hero">
        <span className="skeleton__dot skeleton__dot--big" />
        <span className="skeleton__lines">
          <span className="skeleton__bar skeleton__bar--title" style={{ width: '60%' }} />
          <span className="skeleton__bar" style={{ width: '40%' }} />
          <span className="skeleton__pill" />
          <span className="skeleton__bar" style={{ width: '80%' }} />
        </span>
      </div>
      <div className="card skeleton" style={{ height: 220 }} />
    </div>
  );
}
