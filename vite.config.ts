import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LYRICS_PROXY_ALLOWED_HOSTS = new Set([
  'unison.betterlyrics.org',
  'unison.boidu.dev',
  'api.betterlyrics.org',
  'lyrics-api.boidu.dev',
  'lyrics-api.binimum.org',
  'lyricsplus.binimum.org',
  'lrc.red',
]);

function ezokeLyricsProxyPlugin(): Plugin {
  const mountProxy = (middlewares: {
    use: (
      path: string,
      handler: (
        req: import('node:http').IncomingMessage,
        res: import('node:http').ServerResponse,
      ) => void,
    ) => void;
  }) => {
    middlewares.use('/api/lyrics-proxy', async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      const reqUrl = new URL(req.url ?? '', 'http://localhost');
      const targetRaw = reqUrl.searchParams.get('url');
      if (!targetRaw) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Missing url parameter' }));
        return;
      }

      let targetUrl: URL;
      try {
        targetUrl = new URL(targetRaw);
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid url parameter' }));
        return;
      }

      if (targetUrl.protocol !== 'https:' || !LYRICS_PROXY_ALLOWED_HOSTS.has(targetUrl.hostname)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Target host is not allowed' }));
        return;
      }

      const headers: Record<string, string> = {
        Accept: 'application/json, text/plain, application/xml, text/xml, */*',
        'User-Agent': 'EZoke/1.0',
      };
      const apiKey = req.headers['x-api-key'];
      if (typeof apiKey === 'string' && apiKey.trim()) {
        headers['X-API-Key'] = apiKey.trim();
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        const body = await upstream.text();
        res.statusCode = upstream.status;
        res.setHeader(
          'Content-Type',
          upstream.headers.get('content-type') || 'text/plain; charset=utf-8',
        );
        res.end(body);
      } catch (error) {
        const isAbort = error instanceof Error && error.name === 'AbortError';
        res.statusCode = isAbort ? 504 : 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Upstream lyrics request failed' }));
      } finally {
        clearTimeout(timeout);
      }
    });
  };

  return {
    name: 'ezoke-lyrics-proxy',
    configureServer(server) {
      mountProxy(server.middlewares);
    },
    configurePreviewServer(server) {
      mountProxy(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [
    ezokeLyricsProxyPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'logos/*.png', 'impulse-responses/*.wav'],
      manifest: {
        name: 'EzOke',
        short_name: 'EzOke',
        description: 'Offline-first videoke stage with synced lyrics and phone songbook',
        theme_color: '#161920',
        background_color: '#0F1115',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,wav}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/data\/songbook-catalog\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'ezoke-songbook-catalog',
            },
          },
          {
            urlPattern: /^https:\/\/(www\.)?googleapis\.com\/youtube\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/(www\.)?youtube(-nocookie)?\.com\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/i\.ytimg\.com\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/') ||
            id.includes('node_modules/zustand/')
          ) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (id.includes('node_modules/dexie/')) {
            return 'vendor-dexie';
          }
          if (id.includes('node_modules/lucide-react/') || id.includes('node_modules/qrcode/')) {
            return 'vendor-ui';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    testTimeout: 15000,
    setupFiles: ['./tests/setup.ts'],
    include: [
      'tests/unit/**/*.test.{ts,tsx}',
      'tests/component/**/*.test.{ts,tsx}',
      'src/**/*.test.{ts,tsx}',
    ],
  },
});
