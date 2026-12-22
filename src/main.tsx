import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { App } from './App';
import { installProClickTracking } from './lib/analytics';
import { AuthProvider } from './lib/auth';
import { initSentry } from './lib/sentry';
import './styles.css';

// Захист від clickjacking: сторінку не можна вбудувати в чужий iframe (frame-ancestors у <meta> не працює,
// а заголовки GitHub Pages задати не можна). Inline-скрипт заборонено CSP, тому перевірка тут.
if (window.top !== window.self) {
  window.top!.location.href = window.self.location.href;
}

// Після деплою стара вкладка може просити вже видалені чанки сторінок → один раз перезавантажуємося.
// Без мережі не перезавантажуємо (інакше браузер покаже свою сторінку «немає інтернету» й сайт зникне) —
// тоді помилку ловить ErrorBoundary з кнопкою «Оновити сторінку».
const RELOAD_KEY = 'padel-lvl:chunk-reload';
const reloadOnce = (): boolean => {
  if (!navigator.onLine || sessionStorage.getItem(RELOAD_KEY)) return false;
  sessionStorage.setItem(RELOAD_KEY, '1');
  location.reload();
  return true;
};
window.addEventListener('vite:preloadError', (e) => {
  // preventDefault — лише коли справді перезавантажуємося: тоді імпорт повертає undefined (див. page() в App.tsx);
  // інакше помилка йде далі, до ErrorBoundary (SENTRY-01).
  if (reloadOnce()) e.preventDefault();
});
window.addEventListener('unhandledrejection', (e) => {
  if (/dynamically imported module|Importing a module script failed/i.test(String(e.reason?.message ?? e.reason))) reloadOnce();
});
setTimeout(() => sessionStorage.removeItem(RELOAD_KEY), 10_000);

installProClickTracking();
initSentry();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary resetKey="app">
      <AuthProvider>
        <App />
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
);
