import type { LyricLine, LyricWord, LyricsDocument, LyricsSource } from '@/types/lyrics';
import { createAppError, err, ok, type Result } from '@/types/result';
import { parseLrc, serializeLrc } from './lrcParser';
import type {
  LyricsCandidate,
  LyricsProvider,
  LyricsQuery,
  LyricsStructuredQuery,
} from './LyricsProvider';
import { stripParentheticalsFromDocument } from './parentheticalFilter';
import { parseQrc } from './qrcParser';
import { parseTtml, parseTtmlTimestampMs } from './ttmlParser';

const DEFAULT_UNISON_BASE_URL = 'https://unison.betterlyrics.org';
const FALLBACK_UNISON_BASE_URL = 'https://unison.boidu.dev';
const DEFAULT_BETTER_LYRICS_BASE_URL = 'https://api.betterlyrics.org';
const FALLBACK_BETTER_LYRICS_BASE_URL = 'https://lyrics-api.boidu.dev';
const DEFAULT_BINIMUM_BASE_URL = 'https://lyrics-api.binimum.org';
const DEFAULT_LYRICSPLUS_BASE_URL = 'https://lyricsplus.binimum.org';
const LYRICSPLUS_SOURCES = 'apple,lyricsplus,musixmatch-word,musixmatch,spotify';
const REQUEST_TIMEOUT_MS = 7000;

export interface BetterLyricsProviderOptions {
  baseUrl?: string;
  fallbackBaseUrl?: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface BiniLyricsProviderOptions {
  binimumBaseUrl?: string;
  lyricsPlusBaseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface UnisonProviderOptions {
  baseUrl?: string;
  fallbackBaseUrl?: string;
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
  qrc?: string | null;
  lrc?: string | null;
  lyrics?: string | null;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  content?: string | null;
  title?: string;
  song?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

interface UnisonItemPayload {
  id?: number | string;
  videoId?: string;
  format?: 'ttml' | 'lrc' | 'plain' | string;
  syncType?: string;
  ttml?: string | null;
  lrc?: string | null;
  syncedLyrics?: string | null;
  lyrics?: string | null;
  plainLyrics?: string | null;
  title?: string;
  song?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

interface UnisonEnvelopeResponse extends UnisonItemPayload {
  success?: boolean;
  data?: UnisonItemPayload | UnisonItemPayload[] | null;
  results?: UnisonItemPayload[];
}

const LYRICS_PROXY_ALLOWED_HOSTS = new Set([
  'unison.betterlyrics.org',
  'unison.boidu.dev',
  'api.betterlyrics.org',
  'lyrics-api.boidu.dev',
  'lyrics-api.binimum.org',
  'lyricsplus.binimum.org',
  'lrc.red',
]);

function shouldUseLyricsProxy(url: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (env?.MODE === 'test') {
    return false;
  }
  const protocol = window.location?.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && LYRICS_PROXY_ALLOWED_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function createBrowserAwareFetch(customFetchFn?: typeof fetch): typeof fetch {
  if (customFetchFn) {
    return customFetchFn;
  }
  const baseFetch = globalThis.fetch.bind(globalThis);
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (shouldUseLyricsProxy(url)) {
      try {
        const proxyUrl = `/api/lyrics-proxy?url=${encodeURIComponent(url)}`;
        const proxied = await baseFetch(proxyUrl, init);
        const contentType = (proxied.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.includes('text/html') && proxied.status !== 502 && proxied.status !== 503) {
          return proxied;
        }
      } catch {
        // Fall through to direct fetch when proxy route is unavailable.
      }
    }
    return baseFetch(input, init);
  };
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

function maybeDecodeBase64Text(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('[') || trimmed.includes('<')) {
    return trimmed;
  }
  if (trimmed.length < 24 || !/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    if (typeof atob === 'function') {
      const binary = atob(trimmed);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
      if (decoded.includes('[') || decoded.includes('<tt') || decoded.includes('\n')) {
        return decoded;
      }
    }
  } catch {
    // Keep original string if not valid base64.
  }
  return trimmed;
}

/**
 * Parse a LyricsPlus / KPOE JSON payload into a word/syllable-synced LyricsDocument.
 */
export function parseLyricsPlusJson(
  payload: LyricsPlusResponsePayload,
  fallback: { title: string; artist: string; album?: string; durationSec?: number },
  source: LyricsSource = 'binilyrics',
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
    source,
    updatedAt: Date.now(),
  };

  const cleaned = stripParentheticalsFromDocument(doc);
  if (cleaned.lines.length === 0) {
    return null;
  }
  cleaned.rawLrc = serializeLrc(cleaned);
  return cleaned;
}

function parseRawLyricsText(
  rawText: string,
  meta: { title: string; artist: string; album?: string; durationSec?: number },
  source: LyricsSource,
  formatHint?: string,
): LyricsDocument | null {
  const decoded = maybeDecodeBase64Text(rawText);
  if (!decoded) {
    return null;
  }

  if (
    formatHint === 'ttml' ||
    (decoded.startsWith('<') && (decoded.includes('<tt') || decoded.includes('<p ')))
  ) {
    const parsedTtml = parseTtml(decoded, { ...meta, source });
    if (parsedTtml && parsedTtml.lines.length > 0) {
      return parsedTtml;
    }
  }

  if (
    formatHint === 'qrc' ||
    decoded.includes('LyricContent=') ||
    /^\[\d+,\d+\]/m.test(decoded)
  ) {
    const parsedQrc = parseQrc(decoded, { ...meta, source });
    if (parsedQrc && parsedQrc.lines.length > 0) {
      return parsedQrc;
    }
  }

  const parsedLrc = parseLrc(decoded, {
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    ...(meta.durationSec ? { durationSec: meta.durationSec } : {}),
    source,
  });
  const cleaned = stripParentheticalsFromDocument(parsedLrc);
  if (cleaned.lines.length === 0 && !cleaned.plainText?.trim()) {
    return null;
  }
  return cleaned;
}

function parseProviderPayload(
  payload: BetterLyricsApiResponse | UnisonItemPayload,
  fallback: { title: string; artist: string; album?: string; durationSec?: number },
  source: LyricsSource,
): LyricsDocument | null {
  const title = payload.title || ('song' in payload ? payload.song : undefined) || fallback.title;
  const artist = payload.artist || fallback.artist;
  const album = ('album' in payload ? payload.album : undefined) || fallback.album;
  const durationSec =
    typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0
      ? payload.duration
      : fallback.durationSec;
  const meta = { title, artist, album, durationSec };

  if (typeof payload.ttml === 'string' && payload.ttml.trim().length > 0) {
    const parsed = parseRawLyricsText(payload.ttml, meta, source, 'ttml');
    if (parsed) {
      return parsed;
    }
  }

  if ('qrc' in payload && typeof payload.qrc === 'string' && payload.qrc.trim().length > 0) {
    const parsed = parseRawLyricsText(payload.qrc, meta, source, 'qrc');
    if (parsed) {
      return parsed;
    }
  }

  const formatHint = 'format' in payload && typeof payload.format === 'string' ? payload.format : undefined;
  const rawCandidate =
    (typeof payload.lrc === 'string' && payload.lrc.trim()) ||
    (typeof payload.syncedLyrics === 'string' && payload.syncedLyrics.trim()) ||
    ('lyrics' in payload && typeof payload.lyrics === 'string' && payload.lyrics.trim()) ||
    ('content' in payload && typeof payload.content === 'string' && payload.content.trim()) ||
    (typeof payload.plainLyrics === 'string' && payload.plainLyrics.trim()) ||
    '';

  if (!rawCandidate) {
    return null;
  }

  return parseRawLyricsText(rawCandidate, meta, source, formatHint);
}

function resolveBetterLyricsEnv(options?: BetterLyricsProviderOptions): {
  baseUrls: string[];
  apiKey: string;
  fetchFn: typeof fetch;
  timeoutMs: number;
} {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_BETTER_LYRICS_BASE_URL
      ? String(import.meta.env.VITE_BETTER_LYRICS_BASE_URL)
      : DEFAULT_BETTER_LYRICS_BASE_URL;
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_BETTER_LYRICS_API_KEY
      ? String(import.meta.env.VITE_BETTER_LYRICS_API_KEY)
      : '';

  const primary = (options?.baseUrl ?? envBase).replace(/\/+$/, '');
  const fallback = (options?.fallbackBaseUrl ?? FALLBACK_BETTER_LYRICS_BASE_URL).replace(/\/+$/, '');
  const baseUrls = primary === fallback ? [primary] : [primary, fallback];

  return {
    baseUrls,
    apiKey: (options?.apiKey ?? envKey).trim(),
    fetchFn: createBrowserAwareFetch(options?.fetchFn),
    timeoutMs: options?.timeoutMs ?? REQUEST_TIMEOUT_MS,
  };
}

async function fetchBetterLyricsEndpoint(
  config: {
    baseUrls: string[];
    apiKey: string;
    fetchFn: typeof fetch;
    timeoutMs: number;
  },
  endpointPath: string,
  query: LyricsQuery,
  source: LyricsSource,
): Promise<Result<LyricsDocument | null>> {
  const title = query.title.trim();
  const artist = query.artist.trim();
  if (!title || !artist) {
    return ok(null);
  }

  if (isOffline()) {
    return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach lyrics server.'));
  }

  const params = new URLSearchParams({ s: title, a: artist });
  if (query.album?.trim()) {
    params.set('album', query.album.trim());
  }
  if (typeof query.durationSec === 'number' && Number.isFinite(query.durationSec) && query.durationSec > 0) {
    params.set('d', String(Math.round(query.durationSec)));
  }

  let sawTimeout = false;
  for (const baseUrl of config.baseUrls) {
    const url = `${baseUrl}${endpointPath}?${params.toString()}`;
    const { signal, cleanup } = createTimeoutController(config.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json, application/xml, text/plain',
      };
      if (config.apiKey) {
        headers['X-API-Key'] = config.apiKey;
      }

      const response = await config.fetchFn(url, {
        method: 'GET',
        headers,
        signal,
      });

      if (!response.ok) {
        if (response.status === 404 || response.status === 401 || response.status === 403) {
          return ok(null);
        }
        continue;
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('xml') || contentType.includes('text/plain')) {
        const raw = await response.text();
        const doc = parseRawLyricsText(
          raw,
          { title, artist, album: query.album, durationSec: query.durationSec },
          source,
        );
        if (doc) {
          return ok(doc);
        }
        return ok(null);
      }

      const payload = (await response.json()) as BetterLyricsApiResponse;
      const doc = parseProviderPayload(
        payload,
        { title, artist, album: query.album, durationSec: query.durationSec },
        source,
      );
      return ok(doc);
    } catch (error) {
      if (isTimeoutError(error)) {
        sawTimeout = true;
      }
    } finally {
      cleanup();
    }
  }

  if (sawTimeout) {
    return err(createAppError('NETWORK_TIMEOUT', 'Lyrics request timed out.'));
  }
  return ok(null);
}

function buildSearchCandidate(
  doc: LyricsDocument,
  prefix: string,
  suffixId: string,
  source: LyricsSource,
  fallbackDuration?: number,
): LyricsCandidate {
  const durationSec = doc.durationSec ?? fallbackDuration;
  return {
    id: `${prefix}:${suffixId}:${doc.artist.toLowerCase()}::${doc.title.toLowerCase()}`,
    title: doc.title,
    artist: doc.artist,
    ...(doc.album ? { album: doc.album } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    isSynced: doc.isSynced,
    source,
    document: doc,
  };
}

/**
 * Hierarchy #1: Unison (community-synced word/syllable/line lyrics).
 * Supports lookup by YouTube videoId (`?v=`), song + artist (`?song=&artist=`), and `/lyrics/search?q=`.
 */
export class UnisonProvider implements LyricsProvider {
  readonly name = 'Unison';
  readonly source = 'unison' as const;

  private readonly baseUrls: string[];
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: UnisonProviderOptions) {
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_UNISON_BASE_URL
        ? String(import.meta.env.VITE_UNISON_BASE_URL)
        : DEFAULT_UNISON_BASE_URL;
    const primary = (options?.baseUrl ?? envBase).replace(/\/+$/, '');
    const fallback = (options?.fallbackBaseUrl ?? FALLBACK_UNISON_BASE_URL).replace(/\/+$/, '');
    this.baseUrls = primary === fallback ? [primary] : [primary, fallback];
    this.fetchFn = createBrowserAwareFetch(options?.fetchFn);
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  private async fetchSingleLookup(
    queryString: string,
    fallbackMeta: { title: string; artist: string; album?: string; durationSec?: number },
  ): Promise<Result<LyricsDocument | null>> {
    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach Unison lyrics.'));
    }

    let sawTimeout = false;
    for (const baseUrl of this.baseUrls) {
      const url = `${baseUrl}/lyrics?${queryString}`;
      const { signal, cleanup } = createTimeoutController(this.timeoutMs);
      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json, application/xml, text/plain' },
          signal,
        });
        if (!response.ok) {
          if (response.status === 404 || response.status === 400) {
            return ok(null);
          }
          continue;
        }

        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.includes('xml') || contentType.includes('text/plain')) {
          const raw = await response.text();
          return ok(parseRawLyricsText(raw, fallbackMeta, 'unison'));
        }

        const envelope = (await response.json()) as UnisonEnvelopeResponse;
        const item =
          envelope.data && !Array.isArray(envelope.data) ? envelope.data : envelope;
        const doc = parseProviderPayload(item, fallbackMeta, 'unison');
        return ok(doc);
      } catch (error) {
        if (isTimeoutError(error)) {
          sawTimeout = true;
        }
      } finally {
        cleanup();
      }
    }

    if (sawTimeout) {
      return err(createAppError('NETWORK_TIMEOUT', 'Unison lyrics request timed out.'));
    }
    return ok(null);
  }

  async getByMetadataOrVideo(paramsInput: {
    videoId?: string;
    title: string;
    artist: string;
    album?: string;
    durationSec?: number;
  }): Promise<Result<LyricsDocument | null>> {
    const videoId = paramsInput.videoId?.trim();
    const fallbackMeta = {
      title: paramsInput.title,
      artist: paramsInput.artist,
      album: paramsInput.album,
      durationSec: paramsInput.durationSec,
    };

    if (videoId) {
      const byVideo = await this.fetchSingleLookup(
        `v=${encodeURIComponent(videoId)}`,
        fallbackMeta,
      );
      if (!byVideo.ok) {
        if (byVideo.error.code === 'NETWORK_OFFLINE') {
          return byVideo;
        }
      } else if (byVideo.value && byVideo.value.lines.length > 0) {
        return byVideo;
      }
    }

    if (paramsInput.title.trim() && paramsInput.artist.trim()) {
      return this.getExact({
        title: paramsInput.title,
        artist: paramsInput.artist,
        album: paramsInput.album,
        durationSec: paramsInput.durationSec,
      });
    }

    return ok(null);
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title || !artist) {
      return ok(null);
    }
    const params = new URLSearchParams({ song: title, artist });
    if (query.album?.trim()) {
      params.set('album', query.album.trim());
    }
    if (typeof query.durationSec === 'number' && Number.isFinite(query.durationSec) && query.durationSec > 0) {
      params.set('duration', String(Math.round(query.durationSec)));
    }
    return this.fetchSingleLookup(params.toString(), {
      title,
      artist,
      album: query.album,
      durationSec: query.durationSec,
    });
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach Unison lyrics.'));
    }

    const videoId = structured?.videoId?.trim();
    const q = [structured?.artist?.trim(), structured?.title?.trim()]
      .filter(Boolean)
      .join(' ')
      .trim() || query.trim();
    if (!q && !videoId) {
      return ok([]);
    }

    const candidates: LyricsCandidate[] = [];
    const seenIds = new Set<string>();
    const pushCandidate = (cand: LyricsCandidate) => {
      if (seenIds.has(cand.id)) {
        return;
      }
      seenIds.add(cand.id);
      candidates.push(cand);
    };

    if (videoId) {
      const byVid = await this.getByMetadataOrVideo({
        videoId,
        title: structured?.title?.trim() ?? '',
        artist: structured?.artist?.trim() ?? '',
        durationSec,
      });
      if (byVid.ok && byVid.value && (byVid.value.lines.length > 0 || byVid.value.plainText?.trim())) {
        pushCandidate(
          buildSearchCandidate(
            byVid.value,
            'unison',
            `vid-${videoId}`,
            'unison',
            byVid.value.durationSec ?? durationSec,
          ),
        );
      }
    }

    if (!q) {
      return ok(candidates);
    }

    for (const baseUrl of this.baseUrls) {
      const url = `${baseUrl}/lyrics/search?q=${encodeURIComponent(q)}`;
      const { signal, cleanup } = createTimeoutController(this.timeoutMs);
      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal,
        });
        if (!response.ok) {
          if (response.status === 404) {
            return ok([]);
          }
          continue;
        }
        const envelope = (await response.json()) as UnisonEnvelopeResponse;
        const rows: UnisonItemPayload[] = Array.isArray(envelope.data)
          ? envelope.data
          : Array.isArray(envelope.results)
            ? envelope.results
            : [];

        for (let idx = 0; idx < Math.min(rows.length, 6); idx += 1) {
          const row = rows[idx]!;
          const doc = parseProviderPayload(
            row,
            {
              title: row.song || row.title || structured?.title || query,
              artist: row.artist || structured?.artist || '',
              album: row.album,
              durationSec: row.duration ?? durationSec,
            },
            'unison',
          );
          if (doc && (doc.lines.length > 0 || doc.plainText?.trim())) {
            pushCandidate(
              buildSearchCandidate(
                doc,
                'unison',
                String(row.id ?? row.videoId ?? `row-${idx}`),
                'unison',
                row.duration ?? durationSec,
              ),
            );
          }
        }
        return ok(candidates);
      } catch (error) {
        if (isTimeoutError(error)) {
          if (candidates.length > 0) {
            return ok(candidates);
          }
          return err(createAppError('NETWORK_TIMEOUT', 'Unison search timed out.', error));
        }
      } finally {
        cleanup();
      }
    }

    return ok(candidates);
  }
}

/**
 * Hierarchy #2: Better Lyrics Portato (QQ Music word-synced QRC via Better Lyrics).
 */
export class BetterLyricsPortatoProvider implements LyricsProvider {
  readonly name = 'Better Lyrics Portato';
  readonly source = 'better-lyrics-portato' as const;

  private readonly config: ReturnType<typeof resolveBetterLyricsEnv>;

  constructor(options?: BetterLyricsProviderOptions) {
    this.config = resolveBetterLyricsEnv(options);
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    return fetchBetterLyricsEndpoint(
      this.config,
      '/qq/getLyrics',
      query,
      'better-lyrics-portato',
    );
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    const structuredTitle = structured?.title?.trim() ?? '';
    const structuredArtist = structured?.artist?.trim() ?? '';
    const split =
      structuredTitle && structuredArtist
        ? { title: structuredTitle, artist: structuredArtist }
        : splitLooseQuery(query);
    if (!split) {
      return ok([]);
    }

    const res = await this.getExact({
      title: split.title,
      artist: split.artist,
      durationSec,
    });
    if (!res.ok) {
      return res;
    }
    if (!res.value || res.value.lines.length === 0) {
      return ok([]);
    }
    return ok([
      buildSearchCandidate(res.value, 'portato', 'qq', 'better-lyrics-portato', durationSec),
    ]);
  }
}

/**
 * Hierarchy #3: Better Lyrics (Apple Music syllable/word TTML via Better Lyrics).
 */
export class BetterLyricsProvider implements LyricsProvider {
  readonly name = 'Better Lyrics';
  readonly source = 'better-lyrics' as const;

  private readonly config: ReturnType<typeof resolveBetterLyricsEnv>;

  constructor(options?: BetterLyricsProviderOptions) {
    this.config = resolveBetterLyricsEnv(options);
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    return fetchBetterLyricsEndpoint(this.config, '/getLyrics', query, 'better-lyrics');
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    const structuredTitle = structured?.title?.trim() ?? '';
    const structuredArtist = structured?.artist?.trim() ?? '';
    const split =
      structuredTitle && structuredArtist
        ? { title: structuredTitle, artist: structuredArtist }
        : splitLooseQuery(query);
    if (!split) {
      return ok([]);
    }

    const res = await this.getExact({
      title: split.title,
      artist: split.artist,
      durationSec,
    });
    if (!res.ok) {
      return res;
    }
    if (!res.value || res.value.lines.length === 0) {
      return ok([]);
    }
    return ok([
      buildSearchCandidate(res.value, 'bl', 'ttml', 'better-lyrics', durationSec),
    ]);
  }
}

/**
 * Hierarchy #4: BiniLyrics (Binimum TTML + LyricsPlus aggregator).
 */
export class BiniLyricsProvider implements LyricsProvider {
  readonly name = 'BiniLyrics';
  readonly source = 'binilyrics' as const;

  private readonly binimumBaseUrl: string;
  private readonly lyricsPlusBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: BiniLyricsProviderOptions) {
    const envBinimum =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_BINIMUM_LYRICS_BASE_URL
        ? String(import.meta.env.VITE_BINIMUM_LYRICS_BASE_URL)
        : DEFAULT_BINIMUM_BASE_URL;
    const envLyricsPlus =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_LYRICSPLUS_BASE_URL
        ? String(import.meta.env.VITE_LYRICSPLUS_BASE_URL)
        : DEFAULT_LYRICSPLUS_BASE_URL;

    this.binimumBaseUrl = (options?.binimumBaseUrl ?? envBinimum).replace(/\/+$/, '');
    this.lyricsPlusBaseUrl = (options?.lyricsPlusBaseUrl ?? envLyricsPlus).replace(/\/+$/, '');
    this.fetchFn = createBrowserAwareFetch(options?.fetchFn);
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
        source: 'binilyrics',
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
      return parseLyricsPlusJson(
        payload,
        {
          title,
          artist,
          album: query.album,
          durationSec: query.durationSec,
        },
        'binilyrics',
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

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    const title = query.title.trim();
    const artist = query.artist.trim();
    if (!title || !artist) {
      return ok(null);
    }

    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach BiniLyrics.'));
    }

    let lineFallback: LyricsDocument | null = null;
    let sawTimeout = false;

    try {
      const binimumResults = await this.fetchBinimumResults({
        title,
        artist,
        album: query.album,
        durationSec: query.durationSec,
      });

      for (const hit of binimumResults.slice(0, 2)) {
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

    if (lineFallback) {
      return ok(lineFallback);
    }

    if (sawTimeout) {
      return err(createAppError('NETWORK_TIMEOUT', 'BiniLyrics request timed out.'));
    }

    return ok(null);
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    if (isOffline()) {
      return err(createAppError('NETWORK_OFFLINE', 'Offline mode: cannot reach BiniLyrics.'));
    }

    const structuredTitle = structured?.title?.trim() ?? '';
    const structuredArtist = structured?.artist?.trim() ?? '';
    const split =
      structuredTitle && structuredArtist
        ? { title: structuredTitle, artist: structuredArtist }
        : splitLooseQuery(query);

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
      candidates.push(buildSearchCandidate(doc, 'bini', idTag, 'binilyrics', fallbackDuration));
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

        fetchedTtml.forEach(({ hit, doc }, idx) => {
          pushDoc(doc, hit.isrc || hit.id || `lrc-red-${idx}`, hit.duration ?? durationSec);
        });

        if (!candidates.some((c) => hasWordTiming(c.document))) {
          const lpDoc = await this.fetchLyricsPlus({
            title: split.title,
            artist: split.artist,
            durationSec,
          }).catch(() => null);
          pushDoc(lpDoc, 'lyricsplus', durationSec);
        }
      }

      // Fall back to LyricsPlus catalog search whenever exact lookup found nothing
      // (e.g. artist typo like "Rob Daniel" vs "Rob Deniel", or title-only search).
      if (candidates.length === 0) {
        const primaryCatalogQuery = (query || structuredTitle).trim();
        if (!primaryCatalogQuery) {
          return ok([]);
        }
        let catalogHits = await this.searchLyricsPlusCatalog(primaryCatalogQuery).catch(
          () => [] as LyricsPlusSonglistEntry[],
        );
        if (
          catalogHits.length === 0 &&
          structuredTitle &&
          structuredTitle.toLowerCase() !== primaryCatalogQuery.toLowerCase()
        ) {
          catalogHits = await this.searchLyricsPlusCatalog(structuredTitle).catch(
            () => [] as LyricsPlusSonglistEntry[],
          );
        }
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
        return err(createAppError('NETWORK_TIMEOUT', 'BiniLyrics search timed out.', error));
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
 * Hierarchy #6: Better Lyrics Legato (Kugou line-synced LRC via Better Lyrics).
 */
export class BetterLyricsLegatoProvider implements LyricsProvider {
  readonly name = 'Better Lyrics Legato';
  readonly source = 'better-lyrics-legato' as const;

  private readonly config: ReturnType<typeof resolveBetterLyricsEnv>;

  constructor(options?: BetterLyricsProviderOptions) {
    this.config = resolveBetterLyricsEnv(options);
  }

  async getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>> {
    return fetchBetterLyricsEndpoint(
      this.config,
      '/kugou/getLyrics',
      query,
      'better-lyrics-legato',
    );
  }

  async search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    const structuredTitle = structured?.title?.trim() ?? '';
    const structuredArtist = structured?.artist?.trim() ?? '';
    const split =
      structuredTitle && structuredArtist
        ? { title: structuredTitle, artist: structuredArtist }
        : splitLooseQuery(query);
    if (!split) {
      return ok([]);
    }

    const res = await this.getExact({
      title: split.title,
      artist: split.artist,
      durationSec,
    });
    if (!res.ok) {
      return res;
    }
    if (!res.value || res.value.lines.length === 0) {
      return ok([]);
    }
    return ok([
      buildSearchCandidate(res.value, 'legato', 'kugou', 'better-lyrics-legato', durationSec),
    ]);
  }
}

export const unisonProvider = new UnisonProvider();
export const betterLyricsPortatoProvider = new BetterLyricsPortatoProvider();
export const betterLyricsProvider = new BetterLyricsProvider();
export const biniLyricsProvider = new BiniLyricsProvider();
export const betterLyricsLegatoProvider = new BetterLyricsLegatoProvider();
