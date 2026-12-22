import { href } from '../lib/router';

/** Значення, приховане для Free: показуємо замок і ведемо на сторінку Pro. */
export function ProLock({ has = true }: { has?: boolean }) {
  if (!has) return <span className="muted">—</span>;
  return (
    // мишею/пальцем — перехід на Pro; з клавіатури замок не зупинка Tab (їх по 5 у рядку), а читач екрана
    // чує «доступно в Pro» замість «замок»; одне посилання на Pro — у підказці під таблицею (A11Y-PERF-06)
    <a className="pro-lock" href={href.pro()} title="Доступно в Pro" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
      <span aria-hidden>🔒</span>
      <span className="sr-only">доступно в Pro</span>
    </a>
  );
}
