import { handleApiRequest } from './app';
import type { WorkerEnv } from './types';

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    // Handle API routes via Cloudflare Worker + D1
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }

    // Serve dynamic tonconnect-manifest.json per hostname (User vs Admin)
    if (url.pathname === '/tonconnect-manifest.json') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          },
        });
      }
      const isAdminHost = url.hostname.toLowerCase().startsWith('admin.');
      return new Response(
        JSON.stringify(
          {
            url: url.origin,
            name: isAdminHost ? 'ROXEN Admin' : 'ROXEN',
            iconUrl: 'https://ton.org/download/ton_symbol.png',
          },
          null,
          2,
        ),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Cache-Control': 'public, max-age=300',
          },
        },
      );
    }

    // Serve static assets from Vite build
    if (env.ASSETS) {
      if (
        url.pathname === '/admin' ||
        url.pathname.startsWith('/admin/') ||
        url.hostname.toLowerCase().startsWith('admin.')
      ) {
        const assetAttempt = await env.ASSETS.fetch(request);
        if (assetAttempt.status !== 404) return assetAttempt;
        return env.ASSETS.fetch(new Request(new URL('/admin/index.html', url.origin), request));
      }
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
