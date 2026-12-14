import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.kar': 'audio/midi',
  '.mid': 'audio/midi',
  '.lrc': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const NO_CACHE_BASENAMES = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest']);

function getCacheControl(filePath, resolvedDistDir) {
  const rel = path.relative(resolvedDistDir, filePath).split(path.sep).join('/');
  if (rel.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (NO_CACHE_BASENAMES.has(path.basename(filePath))) {
    return 'no-cache';
  }
  return 'public, max-age=3600';
}

function sendText(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...headers,
  });
  res.end(body);
}

function sendFile(res, method, filePath, resolvedDistDir) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = statSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': getCacheControl(filePath, resolvedDistDir),
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendText(res, 500, 'Internal Server Error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

export function createStaticServer(distDir) {
  const resolvedDistDir = path.resolve(distDir);
  const indexHtmlPath = path.join(resolvedDistDir, 'index.html');

  return http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return;
    }

    const rawUrl = req.url || '/';
    const rawPathname = rawUrl.split(/[?#]/, 1)[0] || '/';

    if (rawPathname === '/healthz') {
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': 2,
        'Cache-Control': 'no-cache',
      });
      res.end(method === 'HEAD' ? undefined : 'ok');
      return;
    }

    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(rawPathname);
    } catch {
      sendText(res, 400, 'Bad Request');
      return;
    }

    // Detect directory traversal segments before path resolution normalizes them away
    const rawSegments = decodedPathname.split('/').filter(Boolean);
    if (rawSegments.includes('..') || decodedPathname.includes('\0')) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    const relativeTarget = rawSegments.join(path.sep);
    const candidatePath = path.resolve(resolvedDistDir, relativeTarget);
    if (candidatePath !== resolvedDistDir && !candidatePath.startsWith(resolvedDistDir + path.sep)) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    if (existsSync(candidatePath) && statSync(candidatePath).isFile()) {
      sendFile(res, method, candidatePath, resolvedDistDir);
      return;
    }

    const hasFileExtension = path.extname(path.posix.basename(decodedPathname)) !== '';
    if (hasFileExtension) {
      sendText(res, 404, 'Not Found');
      return;
    }

    if (!existsSync(indexHtmlPath) || !statSync(indexHtmlPath).isFile()) {
      sendText(res, 500, 'Missing dist/index.html');
      return;
    }

    sendFile(res, method, indexHtmlPath, resolvedDistDir);
  });
}

const isMainEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(__dirname, '..', 'dist');
  const port = Number(process.env.PORT) || 8080;
  const server = createStaticServer(distDir);
  server.listen(port, '0.0.0.0', () => {
    console.log(`EZoke static server listening on http://0.0.0.0:${port}`);
  });
}
