export interface WorkerEnv {
  ALLOWED_ORIGINS?: string;
  UPSTREAM_LYRICS_URL?: string;
  UPSTREAM_API_KEY?: string;
}

interface UpstreamLyricsPayload {
  title?: string;
  trackName?: string;
  artist?: string;
  artistName?: string;
  album?: string;
  albumName?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lyrics?: string | null;
}

function buildCorsHeaders(request: Request, env: WorkerEnv): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
  });

  const allowedRaw = (env.ALLOWED_ORIGINS ?? '*').trim();
  if (allowedRaw === '*') {
    headers.set('Access-Control-Allow-Origin', '*');
    return headers;
  }

  const origin = request.headers.get('Origin') ?? '';
  const allowedList = allowedRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (origin && allowedList.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  } else if (allowedList[0]) {
    headers.set('Access-Control-Allow-Origin', allowedList[0]);
  }

  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Headers,
): Response {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=3600');
  return new Response(JSON.stringify(body), { status, headers });
}

async function queryUpstreamProvider(
  env: WorkerEnv,
  title: string,
  artist: string,
  durationSec: string,
): Promise<Response> {
  const baseUrl = env.UPSTREAM_LYRICS_URL!.trim().replace(/\/+$/, '');
  const url = new URL(baseUrl);
  url.searchParams.set('title', title);
  if (artist) {
    url.searchParams.set('artist', artist);
  }
  if (durationSec) {
    url.searchParams.set('duration', durationSec);
  }

  const headers = new Headers({ Accept: 'application/json' });
  if (env.UPSTREAM_API_KEY?.trim()) {
    headers.set('Authorization', `Bearer ${env.UPSTREAM_API_KEY.trim()}`);
  }

  return fetch(url.toString(), { method: 'GET', headers });
}

async function queryLrclibFallback(
  title: string,
  artist: string,
  durationSec: string,
): Promise<Response> {
  if (artist && durationSec) {
    const exactUrl = new URL('https://lrclib.net/api/get');
    exactUrl.searchParams.set('track_name', title);
    exactUrl.searchParams.set('artist_name', artist);
    exactUrl.searchParams.set('duration', durationSec);

    const exactRes = await fetch(exactUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (exactRes.ok) {
      return exactRes;
    }
  }

  const searchUrl = new URL('https://lrclib.net/api/search');
  searchUrl.searchParams.set('q', [artist, title].filter(Boolean).join(' '));
  const searchRes = await fetch(searchUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!searchRes.ok) {
    return searchRes;
  }

  const items = (await searchRes.json()) as UpstreamLyricsPayload[];
  const first = items.find((item) => item.syncedLyrics || item.plainLyrics) ?? items[0];
  if (!first) {
    return new Response(null, { status: 404 });
  }

  return new Response(JSON.stringify(first), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    if (url.pathname !== '/api/lyrics') {
      return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
    }

    const title = (url.searchParams.get('title') ?? '').trim();
    const artist = (url.searchParams.get('artist') ?? '').trim();
    const durationSec = (url.searchParams.get('duration') ?? '').trim();

    if (!title) {
      return jsonResponse({ error: 'Missing required query parameter: title' }, 400, corsHeaders);
    }

    try {
      const upstreamRes = env.UPSTREAM_LYRICS_URL?.trim()
        ? await queryUpstreamProvider(env, title, artist, durationSec)
        : await queryLrclibFallback(title, artist, durationSec);

      if (upstreamRes.status === 404) {
        return jsonResponse({ error: 'Lyrics not found' }, 404, corsHeaders);
      }

      if (!upstreamRes.ok) {
        return jsonResponse(
          { error: `Upstream lyrics provider returned HTTP ${upstreamRes.status}` },
          502,
          corsHeaders,
        );
      }

      const payload = (await upstreamRes.json()) as UpstreamLyricsPayload;
      const syncedLyrics = payload.syncedLyrics?.trim() || null;
      const plainLyrics = (payload.plainLyrics ?? payload.lyrics)?.trim() || null;

      if (!syncedLyrics && !plainLyrics) {
        return jsonResponse({ error: 'Lyrics not found' }, 404, corsHeaders);
      }

      return jsonResponse(
        {
          title: payload.title ?? payload.trackName ?? title,
          artist: payload.artist ?? payload.artistName ?? artist,
          album: payload.album ?? payload.albumName ?? undefined,
          isSynced: Boolean(syncedLyrics),
          syncedLyrics,
          plainLyrics,
          source: 'proxy',
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Failed to contact upstream lyrics provider' }, 502, corsHeaders);
    }
  },
};
