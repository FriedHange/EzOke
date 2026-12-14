import http from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createStaticServer } from '../../server/serve-dist.mjs';

describe('serve-dist production server', () => {
  const tempDirs: string[] = [];
  const servers: Array<ReturnType<typeof createStaticServer>> = [];

  async function startFixtureServer() {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'ezoke-serve-dist-'));
    tempDirs.push(tmpRoot);
    const distDir = path.join(tmpRoot, 'dist');
    mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    writeFileSync(path.join(tmpRoot, 'package.json'), '{"name":"secret-root-pkg"}', 'utf8');
    writeFileSync(
      path.join(distDir, 'index.html'),
      '<!doctype html><html><body><div id="root">EZoke</div></body></html>',
      'utf8',
    );
    writeFileSync(path.join(distDir, 'assets', 'app-123.js'), 'console.log("ezoke");', 'utf8');

    const server = createStaticServer(distDir);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    return { baseUrl: `http://127.0.0.1:${addr.port}`, port: addr.port };
  }

  afterEach(async () => {
    for (const s of servers.splice(0)) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves /healthz, SPA fallback routes, static assets with cache headers, and blocks traversal', async () => {
    const { baseUrl, port } = await startFixtureServer();

    const healthRes = await fetch(`${baseUrl}/healthz`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.text()).toBe('ok');

    for (const spaPath of ['/', '/host', '/join', '/remote/ABC12345']) {
      const res = await fetch(`${baseUrl}${spaPath}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(await res.text()).toContain('<div id="root">EZoke</div>');
    }

    const assetRes = await fetch(`${baseUrl}/assets/app-123.js`);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('content-type')).toContain('javascript');
    expect(assetRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await assetRes.text()).toBe('console.log("ezoke");');

    const missingAssetRes = await fetch(`${baseUrl}/assets/missing-chunk.js`);
    expect(missingAssetRes.status).toBe(404);

    const rootRelRes = await fetch(`${baseUrl}/../package.json`);
    expect(rootRelRes.status).toBe(404);
    expect(await rootRelRes.text()).not.toContain('secret-root-pkg');

    const rawTraversal = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.get(
        { hostname: '127.0.0.1', port, path: '/%2e%2e/package.json' },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
    });
    expect(rawTraversal.status).toBe(403);
    expect(rawTraversal.body).not.toContain('secret-root-pkg');
  });
});
