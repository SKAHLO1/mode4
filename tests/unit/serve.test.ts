import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createReplayServer, headersFor } from '../../src/server/serve.ts';

const PAGE = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'"><div id="root"></div>`;

it('refuses a page without a security policy', () => {
  expect(() => headersFor('<html></html>')).toThrow(/no security policy/);
});

it('serves the page, health, caching and refusals', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'mode4-serve-'));
  const file = join(folder, 'index.html');
  writeFileSync(file, PAGE);
  const server = createReplayServer({ file, host: '127.0.0.1', port: 0, version: '9.9.9' });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const page = await fetch(base, { headers: { 'accept-encoding': 'identity' } });
    expect(await page.text()).toBe(PAGE);
    expect(page.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    const etag = page.headers.get('etag') as string;
    expect((await fetch(base, { headers: { 'if-none-match': etag } })).status).toBe(304);
    expect(await (await fetch(`${base}/healthz`)).json()).toEqual({ status: 'ok', version: '9.9.9' });
    expect((await fetch(`${base}/index.html?x=1`)).status).toBe(200);
    expect((await fetch(`${base}/dist/index.html`)).status).toBe(404);
    expect((await fetch(base, { method: 'DELETE' })).status).toBe(405);
    const head = await fetch(base, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  } finally {
    server.close();
    rmSync(folder, { recursive: true });
  }
});

