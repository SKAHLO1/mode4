/**
 * Serves the replay for a team. The page is one file with nothing to fetch, so the
 * server only has to deliver it safely and say whether it is healthy.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';

export interface ServeOptions {
  file: string;
  host: string;
  port: number;
  version: string;
  log?: (line: string) => void;
}

export function headersFor(html: string): Record<string, string> {
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
  if (!policy) throw new Error('The built page has no security policy. Run npm run build again');
  return {
    // The header adds what a meta tag cannot: refusing to be framed by another site.
    'Content-Security-Policy': `${policy}; frame-ancestors 'none'`,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  };
}

export function createReplayServer(options: ServeOptions): Server {
  if (!existsSync(options.file)) throw new Error(`The replay page is missing at ${options.file}. Run npm run build first`);
  const html = readFileSync(options.file, 'utf8');
  const security = headersFor(html);
  const body = Buffer.from(html);
  const zipped = gzipSync(body, { level: 9 });
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
  const log = options.log ?? (() => {});

  const send = (request: IncomingMessage, response: ServerResponse, status: number, headers: Record<string, string>, payload: Buffer | string) => {
    const data = typeof payload === 'string' ? Buffer.from(payload) : payload;
    response.writeHead(status, { ...security, 'Content-Length': String(data.length), ...headers });
    response.end(request.method === 'HEAD' ? undefined : data);
  };

  return createServer((request, response) => {
    const started = performance.now();
    response.on('finish', () =>
      log(`${request.method} ${(request.url ?? '').slice(0, 200)} ${response.statusCode} ${(performance.now() - started).toFixed(1)}ms`),
    );
    const path = (request.url ?? '/').split('?')[0];
    const text = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return send(request, response, 405, { ...text, Allow: 'GET, HEAD' }, 'Method not allowed\n');

    if (path === '/healthz')
      return send(
        request,
        response,
        200,
        { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        JSON.stringify({ status: 'ok', version: options.version }),
      );
    if (path !== '/' && path !== '/index.html') return send(request, response, 404, text, 'Not found\n');

    const page = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, { ...security, ETag: etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' });
      return response.end();
    }
    const gzip = /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''));
    return send(request, response, 200, gzip ? { ...page, 'Content-Encoding': 'gzip' } : page, gzip ? zipped : body);
  });
}

/** Starts listening and shuts down cleanly when the process is asked to stop. */
export function serve(options: ServeOptions): Promise<Server> {
  const server = createReplayServer(options);
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'EADDRINUSE' ? new Error(`Port ${options.port} is already in use. Choose another with --port`) : error),
    );
    server.listen(options.port, options.host, () => {
      const stop = (signal: string) => {
        options.log?.(`${signal} received, closing`);
        server.close(() => process.exit(0));
        server.closeIdleConnections();
        setTimeout(() => process.exit(0), 5000).unref();
      };
      process.once('SIGINT', () => stop('SIGINT'));
      process.once('SIGTERM', () => stop('SIGTERM'));
      resolve(server);
    });
  });
}
