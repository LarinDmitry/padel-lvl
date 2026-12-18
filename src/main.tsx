import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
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
const RELOAD_KEY = 'padel-lvl:chunk-reload';
const reloadOnce = () => {
  if (sessionStorage.getItem(RELOAD_KEY)) return;
  sessionStorage.setItem(RELOAD_KEY, '1');
  location.reload();
};
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  reloadOnce();
});
window.addEventListener('unhandledrejection', (e) => {
  if (/dynamically imported module|Importing a module script failed/i.test(String(e.reason?.message ?? e.reason))) reloadOnce();
});
setTimeout(() => sessionStorage.removeItem(RELOAD_KEY), 10_000);

installProClickTracking();
initSentry();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
