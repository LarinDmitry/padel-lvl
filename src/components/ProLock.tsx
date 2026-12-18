import { href } from '../lib/router';

/** Значення, приховане для Free: показуємо замок і ведемо на сторінку Pro. */
export function ProLock({ has = true }: { has?: boolean }) {
  if (!has) return <span className="muted">—</span>;
  return (
    <a className="pro-lock" href={href.pro()} title="Доступно в Pro" onClick={(e) => e.stopPropagation()}>
      🔒
    </a>
  );
}
