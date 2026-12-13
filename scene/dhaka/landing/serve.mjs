// Local landing page for GTA: The Dhaka. Loopback only; serves one self-contained page.
//   bun scene/dhaka/landing/serve.mjs            -> http://127.0.0.1:8816/
//   DHAKA_LANDING_PORT=0  picks a free port; DHAKA_GAME_URL overrides the local game (loopback only).
import { join } from 'node:path';

export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 8816;
export const DEFAULT_GAME = 'http://127.0.0.1:8815/';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Only a loopback http(s) URL may be the Play target, so the page never points at a public deployment. */
export function gameUrl(value = DEFAULT_GAME) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !LOOPBACK.has(url.hostname)) {
    throw new Error('DHAKA_GAME_URL must be a loopback http URL, got ' + value);
  }
  return url;
}

export function createHandler({ game = DEFAULT_GAME, page = join(import.meta.dir, 'index.html') } = {}) {
  const target = gameUrl(game);
  const file = Bun.file(page);
  const security = {
    'Content-Security-Policy': CSP,
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-cache',
  };
  return async function handle(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...security, Allow: 'GET, HEAD' } });
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/play' || pathname === '/play/') {
      return new Response(null, { status: 302, headers: { ...security, Location: target.href } });
    }
    if (pathname === '/' || pathname === '/index.html') {
      const body = request.method === 'HEAD' ? null : file;
      return new Response(body, { headers: { ...security, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response('Not found', { status: 404, headers: { ...security, 'Content-Type': 'text/plain; charset=utf-8' } });
  };
}

export function start({ port = Number(process.env.DHAKA_LANDING_PORT ?? DEFAULT_PORT), game = process.env.DHAKA_GAME_URL || DEFAULT_GAME } = {}) {
  return Bun.serve({ hostname: HOST, port, fetch: createHandler({ game }) });
}

if (import.meta.main) {
  const server = start();
  console.log('GTA: The Dhaka  ' + server.url + '  |  Play opens ' + gameUrl(process.env.DHAKA_GAME_URL || DEFAULT_GAME).href);
}
