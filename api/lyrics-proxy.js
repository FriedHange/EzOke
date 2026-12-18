const ALLOWED_HOSTS = new Set([
  'unison.betterlyrics.org',
  'unison.boidu.dev',
  'api.betterlyrics.org',
  'lyrics-api.boidu.dev',
  'lyrics-api.binimum.org',
  'lyricsplus.binimum.org',
  'lrc.red',
]);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawUrl = Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url;
  if (!rawUrl || typeof rawUrl !== 'string') {
    res.status(400).json({ error: 'Missing url parameter' });
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    res.status(400).json({ error: 'Invalid url parameter' });
    return;
  }

  if (parsedUrl.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsedUrl.hostname)) {
    res.status(403).json({ error: 'Target host is not allowed' });
    return;
  }

  const upstreamHeaders = {
    Accept: 'application/json, text/plain, application/xml, text/xml, */*',
    'User-Agent': 'EZoke/1.0',
  };

  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.trim()) {
    upstreamHeaders['X-API-Key'] = apiKey.trim();
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const upstream = await fetch(parsedUrl.toString(), {
      method: 'GET',
      headers: upstreamHeaders,
      signal: controller.signal,
    });

    const contentType = upstream.headers.get('content-type') || 'text/plain; charset=utf-8';
    const body = await upstream.text();

    res.setHeader('Content-Type', contentType);
    if (upstream.ok) {
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(upstream.status).send(body);
  } catch (error) {
    const isAbort = error && typeof error === 'object' && error.name === 'AbortError';
    res.status(isAbort ? 504 : 502).json({
      error: isAbort ? 'Upstream lyrics request timed out' : 'Failed to reach upstream lyrics host',
    });
  } finally {
    clearTimeout(timeout);
  }
}
