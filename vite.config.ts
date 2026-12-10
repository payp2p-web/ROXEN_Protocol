import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import path from 'path';
import { defineConfig } from 'vite';

function resolveCanonicalAppUrl(): string {
  const envUrl = (process.env.VITE_APP_URL || '').trim();
  if (/^https?:\/\/.+/i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  return 'https://roxen-protocol.pages.dev';
}

function handleMultiSiteMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const url = req.url || '/';
  if (url === '/tonconnect-manifest.json' || url.startsWith('/tonconnect-manifest.json?')) {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.end();
      return;
    }
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
      .split(',')[0]
      .trim();
    const isAdminHost = host.toLowerCase().startsWith('admin.');
    const siteUrl = isAdminHost ? 'https://roxen-admin.pages.dev' : resolveCanonicalAppUrl();
    const payload = JSON.stringify(
      {
        url: siteUrl,
        name: isAdminHost ? 'ROXEN Admin' : 'ROXEN Protocol',
        iconUrl: 'https://ton.org/download/ton_symbol.png',
      },
      null,
      2,
    );
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(payload);
    return;
  }

  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const isAdminSubdomain = host.startsWith('admin.');
  const pathOnly = url.split('?')[0];
  const isStaticAsset = pathOnly.includes('.') || pathOnly.startsWith('/@') || pathOnly.startsWith('/node_modules');

  if (
    pathOnly === '/admin' ||
    (pathOnly.startsWith('/admin/') && !isStaticAsset) ||
    (isAdminSubdomain && !isStaticAsset && !pathOnly.startsWith('/user/'))
  ) {
    req.url = '/admin/index.html';
  }
  next();
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            const manifestPayload = JSON.stringify(
              {
                url: resolveCanonicalAppUrl(),
                name: 'ROXEN Protocol',
                iconUrl: 'https://ton.org/download/ton_symbol.png',
              },
              null,
              2,
            );
            fs.writeFileSync(
              path.resolve(distDir, 'tonconnect-manifest.json'),
              `${manifestPayload}\n`,
              'utf8',
            );
          }
        },
      },
      {
        name: 'ton-manifest-and-admin-rewrite',
        configureServer(server) {
          server.middlewares.use(handleMultiSiteMiddleware);
        },
        configurePreviewServer(server) {
          server.middlewares.use(handleMultiSiteMiddleware);
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          user: path.resolve(__dirname, 'index.html'),
          admin: path.resolve(__dirname, 'admin/index.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@shared': path.resolve(__dirname, 'shared'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
