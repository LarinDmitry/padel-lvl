import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const SUPABASE = 'https://ukqflzakelwvxioghlsg.supabase.co';

// Content-Security-Policy только для сборки (dev-сервер Vite использует inline-скрипты и websocket HMR).
// GitHub Pages не умеет задавать заголовки, поэтому политика — в <meta>.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://telegram.org",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${SUPABASE}`,
  `media-src 'self' blob: ${SUPABASE}`,
  `connect-src 'self' ${SUPABASE} wss://ukqflzakelwvxioghlsg.supabase.co https://api.rankedin.com https://*.ingest.de.sentry.io`,
  'frame-src https://oauth.telegram.org',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const csp = (): Plugin => ({
  name: 'csp-meta',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

// GitHub Pages отдаёт сайт из /padel-lvl/, поэтому base относительный.
export default defineConfig({
  plugins: [react(), csp()],
  base: './',
  build: {
    rollupOptions: {
      output: {
        // библиотеки отдельно: меняются редко и остаются в кэше браузера между деплоями
        manualChunks: {
          react: ['react', 'react-dom'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
