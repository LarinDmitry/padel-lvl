import { SENTRY_DSN } from '../config';

// Sentry ловит ошибки JavaScript у пользователей. SDK грузится отдельным чанком после первого рендера,
// чтобы не замедлять открытие сайта. Личные данные не отправляются (dataCollection),
// данные входа через Telegram вырезаются из адресов.

type SentryModule = typeof import('@sentry/react');
let sentry: SentryModule | null = null;
const early: unknown[] = [];
let role = 'guest';

const scrub = (s?: string) => s?.replace(/(tgAuthResult|tg_auth|hash|auth_date|access_token|refresh_token)=[^&#\s]*/gi, '$1=[filtered]');

export function initSentry() {
  if (!SENTRY_DSN || import.meta.env.DEV) return;
  // ошибки до загрузки SDK складываем в очередь
  const onError = (e: ErrorEvent) => reportError(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => reportError(e.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const start = () =>
    import('@sentry/react').then((S) => {
      S.init({
        dsn: SENTRY_DSN,
        environment: location.hostname === 'larindmitry.github.io' ? 'production' : location.hostname,
        // никаких личных данных: ни пользователя/IP, ни cookie, ни заголовков, ни тел запросов, ни query-параметров
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        // старые вкладки после деплоя и шум браузерных расширений
        ignoreErrors: [
          'ResizeObserver loop',
          /dynamically imported module/i,
          /Importing a module script failed/i,
          /Failed to fetch dynamically/i,
          'Non-Error promise rejection captured',
        ],
        denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-web-extension:\/\//],
        beforeSend(event) {
          if (event.request?.url) event.request.url = scrub(event.request.url);
          return event;
        },
        beforeBreadcrumb(b) {
          if (b.data?.url) b.data.url = scrub(String(b.data.url));
          if (b.data?.to) b.data.to = scrub(String(b.data.to));
          if (b.data?.from) b.data.from = scrub(String(b.data.from));
          return b;
        },
      });
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      sentry = S;
      S.setTag('role', role);
      for (const e of early.splice(0)) S.captureException(e);
    });
  if ('requestIdleCallback' in window) requestIdleCallback(() => void start(), { timeout: 3000 });
  else setTimeout(() => void start(), 1500);
}

/** Сообщить об ошибке вручную (например, из ErrorBoundary). До загрузки SDK ошибки копятся в очереди. */
export function reportError(e: unknown) {
  if (sentry) sentry.captureException(e);
  else if (early.length < 20) early.push(e);
}

/** Привязать ошибки к роли пользователя (без имени и Telegram). */
export function setSentryRole(r: string) {
  role = r;
  if (sentry) sentry.setTag('role', r);
}
