import { createAppError, err, ok, type Result } from '@/types/result';
import type { LyricsDocument } from '@/types/lyrics';
import { parseLrc } from './lrcParser';
import type { LyricsCandidate, LyricsProvider, LyricsQuery } from './LyricsProvider';

const DEFAULT_LRCLIB_BASE_URL = 'https://lrclib.net/api';
const REQUEST_TIMEOUT_MS = 8000;
const DURATION_MATCH_TOLERANCE_SEC = 5;

export interface LrclibApiRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface LrclibProviderOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function createTimeoutController(timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timerId = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timerId),
  };
}

function isTimeoutError(error: unknown): boolean {
  if (
    error instanceof DOMException &&
    (error.name === 'TimeoutError' || error.name === 'AbortError')
  ) {
    return true;
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return true;
  }
  return false;
}

function recordToLyricsDocument(
  record: LrclibApiRecord,
  fallback?: { title?: string; artist?: string; album?: string },
): LyricsDocument | null {
  const synced = record.syncedLyrics?.trim();
  const plain = record.plainLyrics?.trim();
  const rawContent = synced || plain;

  if (!rawContent) {
    return null;
  }

  const parsed = parseLrc(rawContent, {
    title: record.trackName || fallback?.title || '',
    artist: record.artistName || fallback?.artist || '',
    album: record.albumName || fallback?.album,
    source: 'lrclib',
  });
  if (typeof record.duration === 'number' && Number.isFinite(record.duration) && record.duration > 0) {
    parsed.durationSec = Math.round(record.duration);
  }
  return parsed;
}

function scoreDurationDiff(candidateDurationSec?: number, targetDurationSec?: number): number {
  if (
    typeof candidateDurationSec !== 'number' ||
    typeof targetDurationSec !== 'number' ||
    targetDurationSec <= 0
  ) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.abs(candidateDurationSec - targetDurationSec);
}

export function sortLrclibCandidates(
  candidates: LyricsCandidate[],
  targetDurationSec?: number,
): LyricsCandidate[] {
  return [...candidates].sort((a, b) => {
    // 1. Prefer synced lyrics over plain-text-only lyrics
    if (a.isSynced !== b.isSynced) {
      return a.isSynced ? -1 : 1;
    }

    // 2. Prefer candidates within +/-5s duration tolerance when target duration is known
    const diffA = scoreDurationDiff(a.durationSec, targetDurationSec);
    const diffB = scoreDurationDiff(b.durationSec, targetDurationSec);
    const withinA = diffA <= DURATION_MATCH_TOLERANCE_SEC;
    const withinB = diffB <= DURATION_MATCH_TOLERANCE_SEC;

    if (withinA !== withinB) {
      return withinA ? -1 : 1;
    }

    if (diffA !== diffB) {
      return diffA - diffB;
    }

    return 0;
  });
}

export class LrclibProvider implements LyricsProvider {
  readonly name = 'LRCLIB';
  readonly source = 'lrclib' as const;

  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: LrclibProviderOptions) {
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_LRCLIB_BASE_URL
        ? String(import.meta.env.VITE_LRCLIB_BASE_URL)
        : DEFAULT_LRCLIB_BASE_URL;
    this.baseUrl = (options?.baseUrl ?? envBase).trim().replace(/\/+$/, '');
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title || !artist) {
      return ok(null);
    }

    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach LRCLIB.'));
    }

    const params = new URLSearchParams({
      artist_name: artist,
      track_name: title,
    });
    if (query.album?.trim()) {
      params.set('album_name', query.album.trim());
    }
    if (typeof query.durationSec === 'number' && query.durationSec > 0) {
      params.set('duration', String(Math.round(query.durationSec)));
    }

    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(`${this.baseUrl}/get?${params.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });

      if (response.status === 404) {
        return ok(null);
      }

      if (!response.ok) {
        return err(
          createAppError('API_ERROR', `LRCLIB lookup failed with status ${response.status}.`),
        );
      }

      const payload = (await response.json()) as LrclibApiRecord;
      return ok(
        recordToLyricsDocument(payload, {
          title,
          artist,
          album: query.album,
        }),
      );
    } catch (error) {
      if (isTimeoutError(error)) {
        return err(createAppError('NETWORK_TIMEOUT', 'LRCLIB request timed out.', error));
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Failed to fetch from LRCLIB.',
          error,
        ),
      );
    } finally {
      cleanup();
    }
  }

  async search(query: string, durationSec?: number): Promise<Result<LyricsCandidate[]>> {
    const trimmed = query.trim();
    if (!trimmed) {
      return ok([]);
    }

    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot search LRCLIB.'));
    }

    const params = new URLSearchParams({ q: trimmed });
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);

    try {
      const response = await this.fetchFn(`${this.baseUrl}/search?${params.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });

      if (!response.ok) {
        return err(
          createAppError('API_ERROR', `LRCLIB search failed with status ${response.status}.`),
        );
      }

      const records = (await response.json()) as LrclibApiRecord[];
      if (!Array.isArray(records)) {
        return ok([]);
      }

      const candidates: LyricsCandidate[] = [];
      for (const record of records) {
        const document = recordToLyricsDocument(record);
        if (!document) {
          continue;
        }
        candidates.push({
          id: `lrclib:${record.id}`,
          title: record.trackName || document.title,
          artist: record.artistName || document.artist,
          ...(record.albumName ? { album: record.albumName } : {}),
          ...(typeof record.duration === 'number' ? { durationSec: record.duration } : {}),
          isSynced: document.isSynced,
          ...(record.instrumental !== undefined ? { instrumental: record.instrumental } : {}),
          source: 'lrclib',
          document,
        });
      }

      return ok(sortLrclibCandidates(candidates, durationSec));
    } catch (error) {
      if (isTimeoutError(error)) {
        return err(createAppError('NETWORK_TIMEOUT', 'LRCLIB search timed out.', error));
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Failed to search LRCLIB.',
          error,
        ),
      );
    } finally {
      cleanup();
    }
  }
}

export const lrclibProvider = new LrclibProvider();
