import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import './styles.css';

// Защита от clickjacking: страницу нельзя встроить в чужой iframe (frame-ancestors в <meta> не работает,
// а заголовки GitHub Pages задать нельзя). Inline-скрипт запрещён CSP, поэтому проверка здесь.
if (window.top !== window.self) {
  window.top!.location.href = window.self.location.href;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
