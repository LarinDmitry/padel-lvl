import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages отдаёт сайт из /padel-lvl/, поэтому base относительный.
export default defineConfig({
  plugins: [react()],
  base: './',
});
