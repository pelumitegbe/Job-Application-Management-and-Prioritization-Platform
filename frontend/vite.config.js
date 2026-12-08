import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { APP_NAME, APP_FULL_NAME, APP_TAGLINE } from './src/brand.js';

// Fills %APP_NAME%, %APP_FULL_NAME% and %APP_TAGLINE% in index.html from
// src/brand.js, so the page title and metadata match the in-app branding.
function brandHtml() {
  const values = { APP_NAME, APP_FULL_NAME, APP_TAGLINE };
  return {
    name: 'brand-html',
    transformIndexHtml: (html) => html.replace(/%(APP_NAME|APP_FULL_NAME|APP_TAGLINE)%/g, (_, key) => values[key]),
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandHtml()],
  resolve: {
    // "@/components/ui/button" -> src/components/ui/button (shadcn/ui convention)
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Fail instead of silently moving to another port: the backend's CORS
    // configuration only allows http://localhost:5173.
    strictPort: true,
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    restoreMocks: true,
    css: false,
  },
});
