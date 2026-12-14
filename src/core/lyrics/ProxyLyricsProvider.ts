import { createAppError, err, ok, type Result } from '@/types/result';
import type { LyricsDocument } from '@/types/lyrics';
import { parseLrc } from './lrcParser';
import type { LyricsCandidate, LyricsProvider, LyricsQuery } from './LyricsProvider';

const REQUEST_TIMEOUT_MS = 8000;

interface ProxyLyricsResponse {
  title?: string;
  artist?: string;
  album?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lyrics?: string | null;
}

export interface ProxyLyricsProviderOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export class ProxyLyricsProvider implements LyricsProvider {
  readonly name = 'ProxyLyrics';
  readonly source = 'proxy' as const;

  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: ProxyLyricsProviderOptions) {
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_LYRICS_PROXY_URL
        ? String(import.meta.env.VITE_LYRICS_PROXY_URL)
        : '';
    this.baseUrl = (options?.baseUrl ?? envBase).trim().replace(/\/+$/, '');
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return this.baseUrl.length > 0;
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    if (!this.isConfigured()) {
      return ok(null);
    }

    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach lyrics proxy.'));
    }

    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title) {
      return ok(null);
    }

    const params = new URLSearchParams({ title });
    if (artist) {
      params.set('artist', artist);
    }
    if (typeof query.durationSec === 'number' && query.durationSec > 0) {
      params.set('duration', String(Math.round(query.durationSec)));
    }

    const controller = new AbortController();
    const timerId = setTimeout(() => {
      controller.abort(new DOMException('Proxy request timed out', 'TimeoutError'));
    }, this.timeoutMs);

    try {
      const response = await this.fetchFn(`${this.baseUrl}/api/lyrics?${params.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (response.status === 404) {
        return ok(null);
      }

      if (!response.ok) {
        return err(createAppError('API_ERROR', `Lyrics proxy returned status ${response.status}.`));
      }

      const payload = (await response.json()) as ProxyLyricsResponse;
      const raw =
        payload.syncedLyrics?.trim() || payload.plainLyrics?.trim() || payload.lyrics?.trim();
      if (!raw) {
        return ok(null);
      }

      const doc = parseLrc(raw, {
        title: payload.title || title,
        artist: payload.artist || artist,
        album: payload.album || query.album,
        source: 'proxy',
      });
      return ok(doc);
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (timedOut) {
        return err(createAppError('NETWORK_TIMEOUT', 'Lyrics proxy request timed out.', error));
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Failed to fetch from lyrics proxy.',
          error,
        ),
      );
    } finally {
      clearTimeout(timerId);
    }
  }

  async search(query: string, durationSec?: number): Promise<Result<LyricsCandidate[]>> {
    if (!this.isConfigured() || !query.trim()) {
      return ok([]);
    }

    const result = await this.getExact({
      title: query.trim(),
      artist: '',
      durationSec,
    });
    if (!result.ok) {
      return result;
    }
    if (!result.value) {
      return ok([]);
    }

    const doc = result.value;
    return ok([
      {
        id: `proxy:${doc.id}`,
        title: doc.title,
        artist: doc.artist,
        ...(doc.album ? { album: doc.album } : {}),
        ...(durationSec !== undefined ? { durationSec } : {}),
        isSynced: doc.isSynced,
        source: 'proxy',
        document: doc,
      },
    ]);
  }
}

export const proxyLyricsProvider = new ProxyLyricsProvider();
