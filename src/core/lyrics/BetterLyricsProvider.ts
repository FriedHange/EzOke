import type { LyricLine, LyricWord, LyricsDocument } from '@/types/lyrics';
import { createAppError, err, ok, type Result } from '@/types/result';
import { parseLrc, serializeLrc } from './lrcParser';
import type {
  LyricsCandidate,
  LyricsProvider,
  LyricsQuery,
  LyricsStructuredQuery,
} from './LyricsProvider';
import { stripParentheticalsFromDocument } from './parentheticalFilter';
import { parseTtml, parseTtmlTimestampMs } from './ttmlParser';

const DEFAULT_BINIMUM_BASE_URL = 'https://lyrics-api.binimum.org';
const DEFAULT_LYRICSPLUS_BASE_URL = 'https://lyricsplus.binimum.org';
const DEFAULT_BETTER_LYRICS_BASE_URL = 'https://api.betterlyrics.org';
const DEFAULT_UNISON_BASE_URL = 'https://unison.betterlyrics.org';
const LYRICSPLUS_SOURCES = 'apple,lyricsplus,musixmatch-word,musixmatch,spotify';
const REQUEST_TIMEOUT_MS = 7000;

export interface BetterLyricsProviderOptions {
  binimumBaseUrl?: string;
  lyricsPlusBaseUrl?: string;
  baseUrl?: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface UnisonProviderOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface BinimumSearchResult {
  id?: string;
  isrc?: string;
  track_name?: string;
  artist_name?: string;
  album_name?: string;
  duration?: number;
  timing_type?: string;
  lyricsUrl?: string;
}

interface BinimumSearchResponse {
  results?: BinimumSearchResult[];
}

export interface LyricsPlusSyllabusItem {
  time?: number;
  duration?: number;
  text?: string;
  isBackground?: boolean;
}

export interface LyricsPlusLineItem {
  time?: number;
  duration?: number;
  text?: string;
  syllabus?: LyricsPlusSyllabusItem[];
  element?: {
    isBackground?: boolean;
  };
}

export interface LyricsPlusResponsePayload {
  type?: string;
  metadata?: {
    source?: string;
    title?: string;
    artist?: string;
    album?: string;
    totalDuration?: string;
    durationMs?: number;
  };
  lyrics?: LyricsPlusLineItem[];
}

interface LyricsPlusSonglistEntry {
  title?: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
}

interface LyricsPlusSonglistResponse {
  results?: LyricsPlusSonglistEntry[];
}

interface BetterLyricsApiResponse {
  ttml?: string | null;
  lrc?: string | null;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

interface UnisonApiResponse {
  id?: number;
  videoId?: string;
  format?: 'ttml' | 'lrc' | 'plain';
  ttml?: string | null;
  lrc?: string | null;
  syncedLyrics?: string | null;
  lyrics?: string | null;
  plainLyrics?: string | null;
  title?: string;
  song?: string;
  artist?: string;
  duration?: number;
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

function hasWordTiming(doc: LyricsDocument | null | undefined): boolean {
  return Boolean(doc?.lines.some((line) => Array.isArray(line.words) && line.words.length > 0));
}

function splitLooseQuery(query: string): { artist: string; title: string } | null {
  const cleaned = query.trim();
  if (!cleaned) {
    return null;
  }
  const dashMatch = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    return { artist: dashMatch[1]!.trim(), title: dashMatch[2]!.trim() };
  }
  const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch) {
    return { title: byMatch[1]!.trim(), artist: byMatch[2]!.trim() };
  }
  return null;
}

function isWordTimingType(timingType: string | undefined): boolean {
  const normalized = (timingType ?? '').trim().toLowerCase();
  return normalized === 'word' || normalized === 'syllable' || normalized === 'richsync';
}

function durationDelta(a: number | undefined, b: number | undefined): number {
  if (typeof a !== 'number' || !Number.isFinite(a) || typeof b !== 'number' || !Number.isFinite(b)) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.abs(a - b);
}

/**
 * Parse a LyricsPlus / KPOE JSON payload (used by Better Lyrics public aggregators)
 * into a word/syllable-synced LyricsDocument when syllabus entries are present.
 */
export function parseLyricsPlusJson(
  payload: LyricsPlusResponsePayload,
  fallback: { title: string; artist: string; album?: string; durationSec?: number },
): LyricsDocument | null {
  if (!Array.isArray(payload.lyrics) || payload.lyrics.length === 0) {
    return null;
  }

  const lines: LyricLine[] = [];

  for (const item of payload.lyrics) {
    if (item.element?.isBackground === true) {
      continue;
    }

    const syllabusItems = Array.isArray(item.syllabus)
      ? item.syllabus.filter(
          (syl) => syl.isBackground !== true && typeof syl.text === 'string' && syl.text.trim().length > 0,
        )
      : [];

    const words: LyricWord[] = [];
    const textParts: string[] = [];

    for (let idx = 0; idx < syllabusItems.length; idx += 1) {
      const syl = syllabusItems[idx]!;
      const rawText = syl.text ?? '';
      const trimmedToken = rawText.trim();
      if (!trimmedToken) {
        continue;
      }

      const startMs =
        typeof syl.time === 'number' && Number.isFinite(syl.time) && syl.time >= 0
          ? Math.round(syl.time)
          : null;
      const sylDurationMs =
        typeof syl.duration === 'number' && Number.isFinite(syl.duration) && syl.duration > 0
          ? Math.round(syl.duration)
          : null;
      const hasTrailingSpace = /\s$/.test(rawText);

      if (startMs !== null) {
        words.push({
          timeMs: startMs,
          ...(sylDurationMs !== null ? { endTimeMs: startMs + sylDurationMs } : {}),
          text: trimmedToken,
          ...(!hasTrailingSpace ? { joinNext: true } : {}),
        });
      }

      textParts.push(trimmedToken + (hasTrailingSpace ? ' ' : ''));
    }

    if (words.length > 0) {
      delete words[words.length - 1]!.joinNext;
    }

    const reconstructedText = textParts.join('').replace(/\s+/g, ' ').trim();
    const fallbackText = typeof item.text === 'string' ? item.text.replace(/\s+/g, ' ').trim() : '';
    const lineText = reconstructedText || fallbackText;
    if (!lineText) {
      continue;
    }

    const itemTimeMs =
      typeof item.time === 'number' && Number.isFinite(item.time) && item.time >= 0
        ? Math.round(item.time)
        : words[0]?.timeMs ?? null;
    if (itemTimeMs === null) {
      continue;
    }

    const itemDurationMs =
      typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0
        ? Math.round(item.duration)
        : null;
    const lastWordEnd = words.length > 0 ? words[words.length - 1]!.endTimeMs : undefined;
    const lineEndMs =
      itemDurationMs !== null
        ? itemTimeMs + itemDurationMs
        : lastWordEnd !== undefined && lastWordEnd > itemTimeMs
          ? lastWordEnd
          : undefined;

    lines.push({
      timeMs: itemTimeMs,
      ...(lineEndMs !== undefined ? { endTimeMs: lineEndMs } : {}),
      text: lineText,
      ...(words.length > 0 ? { words } : {}),
    });
  }

  if (lines.length === 0) {
    return null;
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  const title = payload.metadata?.title?.trim() || fallback.title.trim();
  const artist = payload.metadata?.artist?.trim() || fallback.artist.trim();
  const album = payload.metadata?.album?.trim() || fallback.album?.trim();

  const metaDurationMs =
    typeof payload.metadata?.durationMs === 'number' && payload.metadata.durationMs > 0
      ? payload.metadata.durationMs
      : payload.metadata?.totalDuration
        ? parseTtmlTimestampMs(payload.metadata.totalDuration)
        : null;
  const resolvedDurationSec =
    metaDurationMs && metaDurationMs > 0
      ? Math.round(metaDurationMs / 1000)
      : fallback.durationSec && fallback.durationSec > 0
        ? Math.round(fallback.durationSec)
        : undefined;

  const doc: LyricsDocument = {
    id: `${artist.toLowerCase() || 'unknown'}::${title.toLowerCase() || 'untitled'}`,
    title,
    artist,
    ...(album ? { album } : {}),
    isSynced: true,
    lines,
    plainText: lines.map((line) => line.text).join('\n'),
    ...(resolvedDurationSec !== undefined ? { durationSec: resolvedDurationSec } : {}),
    source: 'better-lyrics',
    updatedAt: Date.now(),
  };

  const cleaned = stripParentheticalsFromDocument(doc);
  if (cleaned.lines.length === 0) {
    return null;
  }
  cleaned.rawLrc = serializeLrc(cleaned);
  return cleaned;
}

function parseProviderPayload(
  payload: BetterLyricsApiResponse | UnisonApiResponse,
  fallback: { title: string; artist: string; album?: string; durationSec?: number },
  source: 'better-lyrics' | 'unison',
): LyricsDocument | null {
  const title = payload.title || ('song' in payload ? payload.song : undefined) || fallback.title;
  const artist = payload.artist || fallback.artist;
  const album = ('album' in payload ? payload.album : undefined) || fallback.album;
  const durationSec =
    typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0
      ? payload.duration
      : fallback.durationSec;

  if (typeof payload.ttml === 'string' && payload.ttml.trim().length > 0) {
    const parsed = parseTtml(payload.ttml, { title, artist, album, durationSec, source });
    if (parsed && parsed.lines.length > 0) {
      return parsed;
    }
  }

  const lrcRaw =
    (typeof payload.lrc === 'string' && payload.lrc.trim()) ||
    (typeof payload.syncedLyrics === 'string' && payload.syncedLyrics.trim()) ||
    ('lyrics' in payload && typeof payload.lyrics === 'string' && payload.lyrics.trim()) ||
    (typeof payload.plainLyrics === 'string' && payload.plainLyrics.trim()) ||
    '';

  if (!lrcRaw) {
    return null;
  }

  if (lrcRaw.startsWith('<') && lrcRaw.includes('<tt')) {
    const parsedTtml = parseTtml(lrcRaw, { title, artist, album, durationSec, source });
    if (parsedTtml && parsedTtml.lines.length > 0) {
      return parsedTtml;
    }
  }

  return parseLrc(lrcRaw, {
    title,
    artist,
    album,
    ...(durationSec ? { durationSec } : {}),
    source,
  });
}

/**
 * Better Lyrics multi-source provider backed by the public databases Better Lyrics relies on:
 * 1) `lrc.red` via Binimum TTML catalog (`https://lyrics-api.binimum.org` -> Apple Music TTML)
 * 2) LyricsPlus / KPOE aggregator (`https://lyricsplus.binimum.org` -> Apple, Musixmatch-word, Spotify)
 * 3) Optional keyed `api.betterlyrics.org` endpoint when `VITE_BETTER_LYRICS_API_KEY` is configured.
 */
export class BetterLyricsProvider implements LyricsProvider {
  readonly name = 'Better Lyrics (TTML)';
  readonly source = 'better-lyrics' as const;

  private readonly binimumBaseUrl: string;
  private readonly lyricsPlusBaseUrl: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: BetterLyricsProviderOptions) {
    const envBinimum =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_BINIMUM_LYRICS_BASE_URL
        ? String(import.meta.env.VITE_BINIMUM_LYRICS_BASE_URL)
        : DEFAULT_BINIMUM_BASE_URL;
    const envLyricsPlus =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_LYRICSPLUS_BASE_URL
        ? String(import.meta.env.VITE_LYRICSPLUS_BASE_URL)
        : DEFAULT_LYRICSPLUS_BASE_URL;
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_BETTER_LYRICS_BASE_URL
        ? String(import.meta.env.VITE_BETTER_LYRICS_BASE_URL)
        : DEFAULT_BETTER_LYRICS_BASE_URL;
    const envKey =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_BETTER_LYRICS_API_KEY
        ? String(import.meta.env.VITE_BETTER_LYRICS_API_KEY)
        : '';

    this.binimumBaseUrl = (options?.binimumBaseUrl ?? envBinimum).replace(/\/+$/, '');
    this.lyricsPlusBaseUrl = (options?.lyricsPlusBaseUrl ?? envLyricsPlus).replace(/\/+$/, '');
    this.baseUrl = (options?.baseUrl ?? envBase).replace(/\/+$/, '');
    this.apiKey = (options?.apiKey ?? envKey).trim();
    this.fetchFn = options?.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  private async fetchBinimumResults(query: {
    title?: string;
    artist?: string;
    album?: string;
    durationSec?: number;
    isrc?: string;
  }): Promise<BinimumSearchResult[]> {
    const params = new URLSearchParams();
    if (query.isrc?.trim()) {
      params.set('isrc', query.isrc.trim().toUpperCase());
    } else if (query.title?.trim() && query.artist?.trim()) {
      params.set('track', query.title.trim());
      params.set('artist', query.artist.trim());
      if (query.album?.trim()) {
        params.set('album', query.album.trim());
      }
      if (typeof query.durationSec === 'number' && Number.isFinite(query.durationSec) && query.durationSec > 0) {
        params.set('duration', String(Math.round(query.durationSec)));
      }
    } else {
      return [];
    }

    const url = `${this.binimumBaseUrl}/?${params.toString()}`;
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!response.ok) {
        return [];
      }
      const data = (await response.json()) as BinimumSearchResponse;
      const results = Array.isArray(data.results) ? data.results.filter((r) => Boolean(r.lyricsUrl)) : [];
      return results.sort((a, b) => {
        const wordDiff = (isWordTimingType(b.timing_type) ? 1 : 0) - (isWordTimingType(a.timing_type) ? 1 : 0);
        if (wordDiff !== 0) {
          return wordDiff;
        }
        return durationDelta(a.duration, query.durationSec) - durationDelta(b.duration, query.durationSec);
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        throw error;
      }
      return [];
    } finally {
      cleanup();
    }
  }

  private async fetchTtmlFromUrl(
    lyricsUrl: string,
    meta: { title: string; artist: string; album?: string; durationSec?: number },
  ): Promise<LyricsDocument | null> {
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(lyricsUrl, {
        method: 'GET',
        headers: { Accept: 'application/ttml+xml, application/xml, text/plain' },
        signal,
      });
      if (!response.ok) {
        return null;
      }
      const ttmlXml = await response.text();
      return parseTtml(ttmlXml, {
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        durationSec: meta.durationSec,
        source: 'better-lyrics',
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        throw error;
      }
      return null;
    } finally {
      cleanup();
    }
  }

  private async fetchLyricsPlus(query: LyricsQuery): Promise<LyricsDocument | null> {
    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title || !artist) {
      return null;
    }

    const params = new URLSearchParams({
      title,
      artist,
      source: LYRICSPLUS_SOURCES,
    });
    if (query.album?.trim()) {
      params.set('album', query.album.trim());
    }
    if (typeof query.durationSec === 'number' && Number.isFinite(query.durationSec) && query.durationSec > 0) {
      params.set('duration', String(Math.round(query.durationSec)));
    }

    const url = `${this.lyricsPlusBaseUrl}/v2/lyrics/get?${params.toString()}`;
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!response.ok) {
        return null;
      }
      const payload = (await response.json()) as LyricsPlusResponsePayload;
      return parseLyricsPlusJson(payload, {
        title,
        artist,
        album: query.album,
        durationSec: query.durationSec,
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        throw error;
      }
      return null;
    } finally {
      cleanup();
    }
  }

  private async searchLyricsPlusCatalog(query: string): Promise<LyricsPlusSonglistEntry[]> {
    const clean = query.trim();
    if (!clean) {
      return [];
    }
    const url = `${this.lyricsPlusBaseUrl}/v1/songlist/search?q=${encodeURIComponent(clean)}`;
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!response.ok) {
        return [];
      }
      const data = (await response.json()) as LyricsPlusSonglistResponse;
      return Array.isArray(data.results) ? data.results : [];
    } catch (error) {
      if (isTimeoutError(error)) {
        throw error;
      }
      return [];
    } finally {
      cleanup();
    }
  }

  private async fetchKeyedBetterLyricsApi(query: LyricsQuery): Promise<LyricsDocument | null> {
    if (!this.apiKey) {
      return null;
    }
    const params = new URLSearchParams({
      s: query.title.trim(),
      a: query.artist.trim(),
    });
    if (query.album?.trim()) {
      params.set('album', query.album.trim());
    }
    if (typeof query.durationSec === 'number' && Number.isFinite(query.durationSec) && query.durationSec > 0) {
      params.set('duration', String(Math.round(query.durationSec)));
    }

    const url = `${this.baseUrl}/getLyrics?${params.toString()}`;
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json, application/xml, text/plain',
          'X-API-Key': this.apiKey,
        },
        signal,
      });
      if (!response.ok) {
        return null;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('xml') || contentType.includes('text/plain')) {
        const raw = await response.text();
        return parseProviderPayload(
          { ttml: raw },
          { title: query.title, artist: query.artist, album: query.album, durationSec: query.durationSec },
          'better-lyrics',
        );
      }
      const payload = (await response.json()) as BetterLyricsApiResponse;
      return parseProviderPayload(
        payload,
        { title: query.title, artist: query.artist, album: query.album, durationSec: query.durationSec },
        'better-lyrics',
      );
    } catch (error) {
      if (isTimeoutError(error)) {
        throw error;
      }
      return null;
    } finally {
      cleanup();
    }
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title || !artist) {
      return ok(null);
    }

    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach Better Lyrics API.'));
    }

    let lineFallback: LyricsDocument | null = null;
    let sawTimeout = false;

    // 1) lrc.red via Binimum (true Apple Music word/syllable TTML)
    try {
      const binimumResults = await this.fetchBinimumResults({
        title,
        artist,
        album: query.album,
        durationSec: query.durationSec,
      });

      const topResults = binimumResults.slice(0, 2);
      for (const hit of topResults) {
        if (!hit.lyricsUrl) {
          continue;
        }
        const doc = await this.fetchTtmlFromUrl(hit.lyricsUrl, {
          title: hit.track_name || title,
          artist: hit.artist_name || artist,
          album: hit.album_name || query.album,
          durationSec: hit.duration ?? query.durationSec,
        });
        if (doc && doc.isSynced && doc.lines.length > 0) {
          if (hasWordTiming(doc)) {
            return ok(doc);
          }
          lineFallback ??= doc;
        }
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        sawTimeout = true;
      }
    }

    // 2) LyricsPlus aggregator (Apple / Musixmatch-word / Spotify / LyricsPlus)
    try {
      const lpDoc = await this.fetchLyricsPlus({
        title,
        artist,
        album: query.album,
        durationSec: query.durationSec,
      });
      if (lpDoc && lpDoc.isSynced && lpDoc.lines.length > 0) {
        if (hasWordTiming(lpDoc)) {
          return ok(lpDoc);
        }
        lineFallback ??= lpDoc;
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        sawTimeout = true;
      }
    }

    // 3) Optional keyed Better Lyrics Go API
    try {
      const keyedDoc = await this.fetchKeyedBetterLyricsApi({
        title,
        artist,
        album: query.album,
        durationSec: query.durationSec,
      });
      if (keyedDoc && keyedDoc.isSynced && keyedDoc.lines.length > 0) {
        if (hasWordTiming(keyedDoc)) {
          return ok(keyedDoc);
        }
        lineFallback ??= keyedDoc;
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        sawTimeout = true;
      }
    }

    if (lineFallback) {
      return ok(lineFallback);
    }

    if (sawTimeout) {
      return err(createAppError('NETWORK_TIMEOUT', 'Better Lyrics request timed out.'));
    }

    return ok(null);
  }

  private toCandidate(doc: LyricsDocument, suffixId: string, fallbackDuration?: number): LyricsCandidate {
    const durationSec = doc.durationSec ?? fallbackDuration;
    return {
      id: `bl:${suffixId}:${doc.artist.toLowerCase()}::${doc.title.toLowerCase()}`,
      title: doc.title,
      artist: doc.artist,
      ...(doc.album ? { album: doc.album } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      isSynced: doc.isSynced,
      source: 'better-lyrics',
      document: doc,
    };
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach Better Lyrics API.'));
    }

    const structuredTitle = structured?.title?.trim() ?? '';
    const structuredArtist = structured?.artist?.trim() ?? '';
    const split = structuredTitle && structuredArtist ? { title: structuredTitle, artist: structuredArtist } : splitLooseQuery(query);

    const candidates: LyricsCandidate[] = [];
    const seenKeys = new Set<string>();
    const pushDoc = (doc: LyricsDocument | null, idTag: string, fallbackDuration?: number) => {
      if (!doc || doc.lines.length === 0) {
        return;
      }
      const key = `${doc.title.trim().toLowerCase()}::${doc.artist.trim().toLowerCase()}::${doc.durationSec ?? fallbackDuration ?? ''}::${hasWordTiming(doc) ? 'w' : 'l'}`;
      if (seenKeys.has(key)) {
        return;
      }
      seenKeys.add(key);
      candidates.push(this.toCandidate(doc, idTag, fallbackDuration));
    };

    try {
      if (split) {
        const binimumHits = await this.fetchBinimumResults({
          title: split.title,
          artist: split.artist,
          durationSec,
        }).catch(() => [] as BinimumSearchResult[]);

        const uniqueHits: BinimumSearchResult[] = [];
        const seenUrls = new Set<string>();
        for (const hit of binimumHits) {
          if (hit.lyricsUrl && !seenUrls.has(hit.lyricsUrl)) {
            seenUrls.add(hit.lyricsUrl);
            uniqueHits.push(hit);
          }
          if (uniqueHits.length >= 3) {
            break;
          }
        }

        const fetchedTtml = await Promise.all(
          uniqueHits.map(async (hit) => ({
            hit,
            doc: await this.fetchTtmlFromUrl(hit.lyricsUrl!, {
              title: hit.track_name || split.title,
              artist: hit.artist_name || split.artist,
              album: hit.album_name,
              durationSec: hit.duration ?? durationSec,
            }).catch(() => null),
          })),
        );

        for (const { hit, doc } of fetchedTtml) {
          pushDoc(doc, hit.isrc || hit.id || 'lrc-red', hit.duration ?? durationSec);
        }

        if (!candidates.some((c) => hasWordTiming(c.document))) {
          const lpDoc = await this.fetchLyricsPlus({
            title: split.title,
            artist: split.artist,
            durationSec,
          }).catch(() => null);
          pushDoc(lpDoc, 'lyricsplus', durationSec);
        }
      } else {
        const effectiveQuery = (structuredTitle || query).trim();
        if (!effectiveQuery) {
          return ok([]);
        }
        const catalogHits = await this.searchLyricsPlusCatalog(effectiveQuery).catch(
          () => [] as LyricsPlusSonglistEntry[],
        );
        const topEntries = [...catalogHits]
          .filter((entry) => Boolean(entry.title?.trim() && entry.artist?.trim()))
          .sort((a, b) => {
            const aSec = a.durationMs ? a.durationMs / 1000 : undefined;
            const bSec = b.durationMs ? b.durationMs / 1000 : undefined;
            return durationDelta(aSec, durationSec) - durationDelta(bSec, durationSec);
          })
          .slice(0, 3);

        await Promise.all(
          topEntries.map(async (entry, idx) => {
            const entryTitle = entry.title!.trim();
            const entryArtist = entry.artist!.trim();
            const entryDurationSec = entry.durationMs ? Math.round(entry.durationMs / 1000) : durationSec;

            const binHits = await this.fetchBinimumResults({
              ...(entry.isrc ? { isrc: entry.isrc } : {}),
              title: entryTitle,
              artist: entryArtist,
              album: entry.album,
              durationSec: entryDurationSec,
            }).catch(() => [] as BinimumSearchResult[]);

            let resolved: LyricsDocument | null = null;
            for (const hit of binHits.slice(0, 2)) {
              if (!hit.lyricsUrl) {
                continue;
              }
              const doc = await this.fetchTtmlFromUrl(hit.lyricsUrl, {
                title: hit.track_name || entryTitle,
                artist: hit.artist_name || entryArtist,
                album: hit.album_name || entry.album,
                durationSec: hit.duration ?? entryDurationSec,
              }).catch(() => null);
              if (doc) {
                resolved = doc;
                if (hasWordTiming(doc)) {
                  break;
                }
              }
            }

            if (!hasWordTiming(resolved)) {
              const lpDoc = await this.fetchLyricsPlus({
                title: entryTitle,
                artist: entryArtist,
                album: entry.album,
                durationSec: entryDurationSec,
              }).catch(() => null);
              if (lpDoc && (hasWordTiming(lpDoc) || !resolved)) {
                resolved = lpDoc;
              }
            }

            pushDoc(resolved, entry.isrc || `search-${idx}`, entryDurationSec);
          }),
        );
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        return err(createAppError('NETWORK_TIMEOUT', 'Better Lyrics search timed out.', error));
      }
    }

    candidates.sort((a, b) => {
      const wordDiff = (hasWordTiming(b.document) ? 1 : 0) - (hasWordTiming(a.document) ? 1 : 0);
      if (wordDiff !== 0) {
        return wordDiff;
      }
      return durationDelta(a.durationSec, durationSec) - durationDelta(b.durationSec, durationSec);
    });

    return ok(candidates);
  }
}

/**
 * Unison community-synced lyrics provider (`https://unison.betterlyrics.org/lyrics?v=<videoId>`).
 * Strictly keyed by YouTube Video ID as implemented in `better-lyrics/cf-api`.
 */
export class UnisonProvider implements LyricsProvider {
  readonly name = 'Unison (Better Lyrics)';
  readonly source = 'unison' as const;

  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: UnisonProviderOptions) {
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_UNISON_BASE_URL
        ? String(import.meta.env.VITE_UNISON_BASE_URL)
        : DEFAULT_UNISON_BASE_URL;
    this.baseUrl = (options?.baseUrl ?? envBase).replace(/\/+$/, '');
    this.fetchFn = options?.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async getByMetadataOrVideo(paramsInput: {
    videoId?: string;
    title: string;
    artist: string;
    durationSec?: number;
  }): Promise<Result<LyricsDocument | null>> {
    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach Unison lyrics API.'));
    }

    const videoId = paramsInput.videoId?.trim();
    if (!videoId) {
      return ok(null);
    }

    const url = `${this.baseUrl}/lyrics?v=${encodeURIComponent(videoId)}`;
    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json, application/xml, text/plain' },
        signal,
      });
      if (!response.ok) {
        return ok(null);
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('xml') || contentType.includes('text/plain')) {
        const raw = await response.text();
        const doc = parseProviderPayload(
          { ttml: raw },
          {
            title: paramsInput.title,
            artist: paramsInput.artist,
            durationSec: paramsInput.durationSec,
          },
          'unison',
        );
        return ok(doc);
      }

      const payload = (await response.json()) as UnisonApiResponse;
      if (payload.format === 'ttml' && typeof payload.lyrics === 'string') {
        return ok(
          parseTtml(payload.lyrics, {
            title: payload.song || payload.title || paramsInput.title,
            artist: payload.artist || paramsInput.artist,
            durationSec: payload.duration ?? paramsInput.durationSec,
            source: 'unison',
          }),
        );
      }

      const doc = parseProviderPayload(
        payload,
        {
          title: paramsInput.title,
          artist: paramsInput.artist,
          durationSec: paramsInput.durationSec,
        },
        'unison',
      );
      return ok(doc);
    } catch (error) {
      if (isTimeoutError(error)) {
        return err(createAppError('NETWORK_TIMEOUT', 'Unison lyrics request timed out.', error));
      }
      return ok(null);
    } finally {
      cleanup();
    }
  }

  async getExact(): Promise<Result<LyricsDocument | null>> {
    // Unison indexes by YouTube videoId (?v=); return null cleanly when only text metadata is supplied.
    return ok(null);
  }

  async search(): Promise<Result<LyricsCandidate[]>> {
    return ok([]);
  }
}

export const betterLyricsProvider = new BetterLyricsProvider();
export const unisonProvider = new UnisonProvider();
