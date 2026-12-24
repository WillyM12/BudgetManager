import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import rootPackage from '../../package.json' with { type: 'json' };

function gitCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'local';
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version),
    __APP_COMMIT__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? gitCommit()),
  },
  plugins: [
    react(),
    VitePWA({
      // La mise à jour est proposée, jamais imposée (docs/02-architecture.md §8.5)
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'BudgetManager',
        short_name: 'Budget',
        description: 'Budget du foyer : virements, suivi des dépenses, maison',
        lang: 'fr',
        start_url: '/',
        display: 'standalone',
        background_color: '#F5F4EE',
        theme_color: '#4F6B4A',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'pwa-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Réception des notifications et toucher (public/push-sw.js).
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/__\//, /^\/(confidentialite|conditions)\.html$/],
      },
    }),
  ],
  build: {
    // Le SDK Firebase pèse ~250 ko compressés ; il est mis en cache par le service worker.
    chunkSizeWarningLimit: 1000,
  },
  server: { port: 5173 },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
  },
});
