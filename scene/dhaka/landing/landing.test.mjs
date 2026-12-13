import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { CSP, DEFAULT_GAME, DEFAULT_PORT, HOST, createHandler, gameUrl, start } from './serve.mjs';

const dir = import.meta.dir;
const html = await Bun.file(join(dir, 'index.html')).text();
const readme = await Bun.file(join(dir, 'README.md')).text();

describe('Dhaka landing page content', () => {
  test('is branded GTA: The Dhaka', () => {
    expect(html).toContain('<title>GTA: The Dhaka</title>');
    expect(html).toMatch(/The Dhaka <span class="bn" lang="bn">ঢাকা<\/span>/);
  });

  test('credits the original game and OpenStreetMap', () => {
    expect(html).toContain('original open-source game by Rami Maalouf');
    expect(html).toContain('© OpenStreetMap contributors');
    expect(html).toContain('Open Database License (ODbL) 1.0');
  });

  test('makes no external requests and links nowhere off-machine', () => {
    // Every URL-bearing attribute must be a fragment, a data: URI or the local /play/ redirect.
    const refs = [...html.matchAll(/\b(?:href|src|action|poster|srcset)\s*=\s*"([^"]*)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(5);
    for (const ref of refs) expect(ref).toMatch(/^(?:#[\w-]+|data:|\/play\/$)/);
    // Besides loopback addresses shown as text, the only absolute URL is the SVG namespace, which is never fetched.
    const absolute = [...html.matchAll(/https?:\/\/[^\s"'<)]+/g)].map((m) => m[0]);
    for (const url of absolute) expect(url).toMatch(/^(?:http:\/\/www\.w3\.org\/2000\/svg|http:\/\/127\.0\.0\.1:88(?:15|16)\/)$/);
    expect(html).not.toMatch(/@import|url\(\s*['"]?(?!#|data:)/i);
    expect(html).not.toMatch(/<script|<iframe|<link rel="(?:stylesheet|preconnect|preload)"/i);
  });

  test('does not reuse Toronto branding, art or production sites', () => {
    expect(html).not.toMatch(/6ix|playthe6ix|launch\/public|driver-ace|CN Tower|Toronto/i);
    expect(html).not.toMatch(/\.(?:webp|png|jpe?g|mp4|mp3|woff2?|glb)\b/i);
  });

  test('covers the planned Dhaka features', () => {
    for (const text of ['Gulshan 1 Circle', 'Banani Road 11', 'Hatirjheel', 'Tejgaon', 'Dhanmondi', 'Old Dhaka', 'Monsoon', 'Bangla signs', 'Buses', 'CNG', 'Pedal rickshaws']) {
      expect(html).toContain(text);
    }
    for (const bn of ['গুলশান', 'বনানী', 'হাতিরঝিল', 'তেজগাঁও', 'ধানমন্ডি', 'পুরান ঢাকা']) expect(html).toContain(bn);
  });

  test('ships its own CSP and respects reduced motion', () => {
    expect(html).toContain(`content="${CSP.replace("; frame-ancestors 'none'", '')}"`);
    expect(html).toContain('prefers-reduced-motion: reduce');
  });

  test('README documents the local commands', () => {
    expect(readme).toContain('bun scene/dhaka/landing/serve.mjs');
    expect(readme).toContain('./play-city dhaka');
    expect(readme).toContain('127.0.0.1:8816');
  });
});

describe('Dhaka landing server', () => {
  const handle = createHandler();
  const get = (path, init) => handle(new Request('http://127.0.0.1:8816' + path, init));

  test('defaults to loopback ports 8816 and 8815', () => {
    expect(HOST).toBe('127.0.0.1');
    expect(DEFAULT_PORT).toBe(8816);
    expect(DEFAULT_GAME).toBe('http://127.0.0.1:8815/');
  });

  test('serves the page with security headers', async () => {
    const response = await get('/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toBe(CSP);
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(await response.text()).toBe(html);
    const head = await get('/', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  test('Play redirects to the local Dhaka game', async () => {
    for (const path of ['/play', '/play/', '/play/?start=x']) {
      const response = await get(path);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('http://127.0.0.1:8815/');
    }
  });

  test('serves nothing else', async () => {
    for (const path of ['/serve.mjs', '/README.md', '/../../../README.md', '/%2e%2e/NOTICES.md', '/landing.test.mjs', '/favicon.ico']) {
      expect((await get(path)).status).toBe(404);
    }
    expect((await get('/', { method: 'POST' })).status).toBe(405);
  });

  test('refuses a non-loopback game URL', () => {
    expect(() => gameUrl('https://example.com/play/')).toThrow(/loopback/);
    expect(() => gameUrl('file:///etc/passwd')).toThrow(/loopback/);
    expect(gameUrl('http://localhost:9000/').href).toBe('http://localhost:9000/');
  });

  describe('over a real loopback socket', () => {
    let server;
    beforeAll(() => { server = start({ port: 0, game: DEFAULT_GAME }); });
    afterAll(() => server?.stop(true));

    test('binds to 127.0.0.1 only', async () => {
      expect(server.hostname).toBe('127.0.0.1');
      const response = await fetch(`http://127.0.0.1:${server.port}/play/`, { redirect: 'manual' });
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(DEFAULT_GAME);
      const page = await fetch(`http://127.0.0.1:${server.port}/`);
      expect(await page.text()).toContain('GTA: The Dhaka');
    });
  });
});
