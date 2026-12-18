import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installProClickTracking } from './lib/analytics';
import { AuthProvider } from './lib/auth';
import { initSentry } from './lib/sentry';
import './styles.css';

// Защита от clickjacking: страницу нельзя встроить в чужой iframe (frame-ancestors в <meta> не работает,
// а заголовки GitHub Pages задать нельзя). Inline-скрипт запрещён CSP, поэтому проверка здесь.
if (window.top !== window.self) {
  window.top!.location.href = window.self.location.href;
}

// После деплоя старая вкладка может просить уже удалённые чанки страниц → один раз перезагружаемся.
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
