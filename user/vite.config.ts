import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

function resolveTargetSiteUrl(defaultUrl: string): string {
  const envUrl = (process.env.VITE_APP_URL || '').trim();
  if (/^https?:\/\/.+/i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  return defaultUrl;
}

// Standalone Vite config for deploying User Website independently to Cloudflare Pages (https://roxen-protocol.pages.dev)
export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, 'public'),
  define: {
    'import.meta.env.VITE_STANDALONE_USER': JSON.stringify('true'),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'cloudflare-tonconnect-manifest-sync',
      closeBundle(error?: Error): void {
        if (error) return;
        const outDir = path.resolve(__dirname, '../dist-user');
        if (!fs.existsSync(outDir)) return;
        const manifestPath = path.resolve(outDir, 'tonconnect-manifest.json');
        const siteUrl = resolveTargetSiteUrl('https://roxen-protocol.pages.dev');
        const payload = JSON.stringify(
          {
            url: siteUrl,
            name: 'ROXEN Protocol',
            iconUrl: 'https://ton.org/download/ton_symbol.png',
          },
          null,
          2,
        );
        fs.writeFileSync(manifestPath, `${payload}\n`, 'utf8');
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/tonconnect-manifest.json' || req.url?.startsWith('/tonconnect-manifest.json?')) {
            if (req.method === 'OPTIONS') {
              res.statusCode = 204;
              res.setHeader('Access-Control-Allow-Origin', '*');
              res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
              res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
              res.end();
              return;
            }
            const siteUrl = resolveTargetSiteUrl('https://roxen-protocol.pages.dev');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
            res.end(
              JSON.stringify(
                {
                  url: siteUrl,
                  name: 'ROXEN Protocol',
                  iconUrl: 'https://ton.org/download/ton_symbol.png',
                },
                null,
                2,
              ),
            );
            return;
          }
          next();
        });
      },
    },
  ],
  build: {
    outDir: path.resolve(__dirname, '../dist-user'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '..'),
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
});
