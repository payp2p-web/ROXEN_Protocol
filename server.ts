import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './worker/app';
import { createLocalD1Database } from './worker/localD1';
import type { WorkerEnv } from './worker/types';

async function startServer() {
  const port = 3000;
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  const dbPath = path.resolve(process.cwd(), '.roxen-local/dev.sqlite');
  const d1 = await createLocalD1Database(dbPath);

  const workerEnv: WorkerEnv = {
    DB: d1,
    SESSION_SECRET: process.env.SESSION_SECRET || 'local-dev-session-secret-change-in-prod',
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
    ADMIN_BOOTSTRAP_SECRET: process.env.ADMIN_BOOTSTRAP_SECRET,
    TON_API_KEY: process.env.TON_API_KEY,
    APP_URL: process.env.APP_URL,
    ADMIN_URL: process.env.ADMIN_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };

  // Delegate all /api/* traffic to the exact Cloudflare Worker handler
  app.all('/api/*', async (req, res) => {
    try {
      const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`;
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      const targetUrl = `${proto}://${String(host).split(',')[0].trim()}${req.originalUrl}`;

      const chunks: Buffer[] = [];
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
      }

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const webReq = new Request(targetUrl, {
        method: req.method,
        headers,
        body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
      });

      const webRes = await handleApiRequest(webReq, workerEnv);
      res.status(webRes.status);
      webRes.headers.forEach((val, key) => {
        res.setHeader(key, val);
      });
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Internal server error' });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, port },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    // Fallback SPA routes through Vite transformIndexHtml
    app.get('*', async (req, res, next) => {
      try {
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
        const isAdmin =
          req.path === '/admin' || req.path.startsWith('/admin/') || host.startsWith('admin.');
        const htmlFile = isAdmin
          ? path.resolve(process.cwd(), 'admin/index.html')
          : path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(htmlFile, 'utf8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).setHeader('Content-Type', 'text/html').end(html);
      } catch (e) {
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/admin*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'admin/index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ROXEN server running on http://0.0.0.0:${port} (D1 SQLite dev parity active)`);
  });
}

void startServer();
