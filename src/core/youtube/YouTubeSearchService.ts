import { parseYouTubeSongTitle } from '@/core/lyrics/titleParser';
import { createAppError, err, ok, type AppError, type Result } from '@/types/result';
import type { Track } from '@/types/track';

const YOUTUBE_SEARCH_URL = 'https://www.googleapis.com/youtube/v3/search';
const YOUTUBE_VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';
const DEFAULT_MAX_RESULTS = 15;
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export type YouTubeSuffixMode = 'karaoke' | 'instrumental' | 'none';

export interface YouTubeSearchOptions {
  preferKaraokeSuffix?: boolean;
  suffixMode?: YouTubeSuffixMode;
  sourceType?: 'youtube-pip' | 'youtube-video';
  maxResults?: number;
}

export interface YouTubeSearchResult {
  items: Track[];
  fromCache: boolean;
  queryUsed: string;
}

interface CacheEntry {
  items: Track[];
  expiresAt: number;
}

interface YTSearchResponseItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface YTSearchResponse {
  items?: YTSearchResponseItem[];
  error?: { message?: string; code?: number };
}

interface YTVideoDetailsItem {
  id?: string;
  contentDetails?: { duration?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface YTVideosResponse {
  items?: YTVideoDetailsItem[];
  error?: { message?: string; code?: number };
}

export function parseIsoDurationMs(iso: string): number {
  if (!iso) {
    return 0;
  }
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!match) {
    return 0;
  }

  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);

  if (days === 0 && hours === 0 && minutes === 0 && seconds === 0) {
    return 0;
  }

  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function pickThumbnailUrl(thumbnails?: {
  high?: { url?: string };
  medium?: { url?: string };
  default?: { url?: string };
}): string | undefined {
  return thumbnails?.high?.url ?? thumbnails?.medium?.url ?? thumbnails?.default?.url;
}

const BACKING_TITLE_REGEX =
  /\b(instrumental|karaoke|minus[\s-]*one|videoke|off[\s-]*vocal|backing\s*track|no\s*vocals?|vocal[\s-]*free|sing[\s-]*along|karafun|magic\s*sing)\b/i;
const VOCAL_COVER_REGEX =
  /\b(vocal\s+cover|sung\s+cover|live\s+cover|acoustic\s+cover\s+by|cover\s+by)\b/i;
const COVER_OR_ORIGINAL_REGEX =
  /\b(cover|official\s+(music\s+)?video|official\s+audio|official\s+lyric\s+video|lyric\s+video|music\s+video|m\/v|\bmv\b|live\s+(at|in|from|performance|session|concert|version)|reaction|remix|sped\s+up|slowed|nightcore|8d\s+audio|1\s+hour)\b/i;
const BACKING_CHANNEL_REGEX =
  /\b(karaoke|instrumental|minus[\s-]*one|videoke|sing\s*king|karafun)\b/i;

export interface BackingTitleClassification {
  isBackingTrack: boolean;
  isCoverOrOriginal: boolean;
  score: number;
}

/**
 * Score a video or catalog title to strictly prioritize true Instrumental / Karaoke backing tracks
 * ahead of vocal covers, music videos, live clips, or untagged original recordings.
 */
export function classifyBackingTitle(
  rawTitle: string,
  channelTitle?: string,
): BackingTitleClassification {
  const cleanTitle = decodeHtmlEntities(rawTitle).trim();
  const cleanChannel = channelTitle ? decodeHtmlEntities(channelTitle).trim() : '';

  const hasBackingKeyword = BACKING_TITLE_REGEX.test(cleanTitle);
  const isVocalCover = VOCAL_COVER_REGEX.test(cleanTitle);
  const hasCoverOrOriginalNoise = COVER_OR_ORIGINAL_REGEX.test(cleanTitle);

  if (hasBackingKeyword && !isVocalCover) {
    return {
      isBackingTrack: true,
      isCoverOrOriginal: false,
      score: hasCoverOrOriginalNoise ? 85 : 100,
    };
  }

  if (isVocalCover || hasCoverOrOriginalNoise) {
    return {
      isBackingTrack: false,
      isCoverOrOriginal: true,
      score: -100,
    };
  }

  if (cleanChannel && BACKING_CHANNEL_REGEX.test(cleanChannel)) {
    return {
      isBackingTrack: false,
      isCoverOrOriginal: false,
      score: 20,
    };
  }

  return {
    isBackingTrack: false,
    isCoverOrOriginal: true,
    score: -20,
  };
}

export class YouTubeSearchService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly apiKeyOverride?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options?: {
    apiKey?: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
    ttlMs?: number;
  }) {
    this.apiKeyOverride = options?.apiKey;
    this.fetchImpl = options?.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.now = options?.now ?? (() => Date.now());
    this.ttlMs = options?.ttlMs ?? CACHE_TTL_MS;
  }

  private getApiKey(): string {
    const raw =
      this.apiKeyOverride !== undefined
        ? this.apiKeyOverride
        : (import.meta.env.VITE_YOUTUBE_API_KEY ?? '');
    return raw.trim();
  }

  isConfigured(): boolean {
    return this.getApiKey().length > 0;
  }

  clearCache(): void {
    this.cache.clear();
  }

  buildQuery(rawQuery: string, options: YouTubeSearchOptions = {}): string {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      return '';
    }

    const mode: YouTubeSuffixMode =
      options.suffixMode ?? (options.preferKaraokeSuffix ? 'karaoke' : 'none');

    if (mode === 'karaoke' && !/\bkaraoke\b/i.test(trimmed)) {
      return `${trimmed} karaoke`;
    }
    if (mode === 'instrumental' && !/\binstrumental\b/i.test(trimmed)) {
      return `${trimmed} instrumental`;
    }
    return trimmed;
  }

  async search(
    rawQuery: string,
    options: YouTubeSearchOptions = {},
  ): Promise<Result<YouTubeSearchResult, AppError>> {
    const queryUsed = this.buildQuery(rawQuery, options);
    if (!queryUsed) {
      return ok({ items: [], fromCache: false, queryUsed: '' });
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return err(
        createAppError(
          'NETWORK_OFFLINE',
          'You are offline. Connect to the internet to search YouTube.',
        ),
      );
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      return err(
        createAppError(
          'VALIDATION_ERROR',
          'YouTube API key is missing. Set VITE_YOUTUBE_API_KEY in your .env file to enable search.',
        ),
      );
    }

    const mode: YouTubeSuffixMode =
      options.suffixMode ?? (options.preferKaraokeSuffix ? 'karaoke' : 'none');
    const resolvedSourceType = options.sourceType ?? 'youtube-pip';
    const maxResults = Math.min(25, Math.max(1, options.maxResults ?? DEFAULT_MAX_RESULTS));
    const fetchMaxResults =
      mode === 'karaoke' || mode === 'instrumental'
        ? Math.min(25, Math.max(maxResults * 2, 15))
        : maxResults;
    const cacheKey = `${queryUsed.toLowerCase()}::${resolvedSourceType}::${maxResults}`;
    const currentNow = this.now();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > currentNow) {
      return ok({
        items: cached.items,
        fromCache: true,
        queryUsed,
      });
    }

    try {
      const searchUrl = new URL(YOUTUBE_SEARCH_URL);
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoEmbeddable', 'true');
      searchUrl.searchParams.set('maxResults', String(fetchMaxResults));
      searchUrl.searchParams.set('q', queryUsed);
      searchUrl.searchParams.set('key', apiKey);

      const searchResponse = await this.fetchImpl(searchUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!searchResponse.ok) {
        return err(await this.mapHttpError(searchResponse));
      }

      const searchData = (await searchResponse.json()) as YTSearchResponse;
      const rawItems = searchData.items ?? [];
      const classified = rawItems
        .map((item, idx) => ({
          item,
          idx,
          videoId: item.id?.videoId ?? '',
          cls: classifyBackingTitle(
            item.snippet?.title ?? '',
            item.snippet?.channelTitle,
          ),
        }))
        .filter((entry) => Boolean(entry.videoId));

      let filtered = classified;
      if (mode === 'karaoke' || mode === 'instrumental') {
        const backingOnly = classified.filter((entry) => entry.cls.isBackingTrack);
        if (backingOnly.length > 0) {
          filtered = backingOnly;
        } else {
          const nonCovers = classified.filter((entry) => !entry.cls.isCoverOrOriginal);
          if (nonCovers.length > 0) {
            filtered = nonCovers;
          }
        }
      }

      filtered.sort((a, b) => b.cls.score - a.cls.score || a.idx - b.idx);
      const selectedEntries = filtered.slice(0, maxResults);
      const videoIds = selectedEntries.map((entry) => entry.videoId);

      if (videoIds.length === 0) {
        this.cache.set(cacheKey, { items: [], expiresAt: currentNow + this.ttlMs });
        return ok({ items: [], fromCache: false, queryUsed });
      }

      const detailsById = await this.fetchVideoDetails(videoIds, apiKey);
      const tracks: Track[] = [];

      for (const { item, videoId } of selectedEntries) {
        const details = detailsById.get(videoId);
        const snippet = details?.snippet ?? item.snippet;
        const durationMs = parseIsoDurationMs(details?.contentDetails?.duration ?? '');

        const rawTitle = snippet?.title?.trim() || 'Untitled YouTube Video';
        const decodedTitle = decodeHtmlEntities(rawTitle);
        const channelTitle = decodeHtmlEntities(snippet?.channelTitle?.trim() || '');
        const parsed = parseYouTubeSongTitle(rawTitle, channelTitle);

        tracks.push({
          id: `yt:${videoId}`,
          songCode: '',
          sourceType: resolvedSourceType,
          youtubeVideoId: videoId,
          title: parsed.title || decodedTitle,
          artist: parsed.artist || 'Unknown Artist',
          durationMs,
          thumbnailUrl: pickThumbnailUrl(snippet?.thumbnails),
          syncOffsetMs: 0,
          isFavorite: false,
          createdAt: currentNow,
        });
      }

      this.cache.set(cacheKey, { items: tracks, expiresAt: currentNow + this.ttlMs });
      return ok({
        items: tracks,
        fromCache: false,
        queryUsed,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        return err(
          createAppError('NETWORK_TIMEOUT', 'YouTube search timed out. Please try again.', error),
        );
      }
      if (error instanceof Error && error.name === 'AbortError') {
        return err(
          createAppError('NETWORK_TIMEOUT', 'YouTube search timed out. Please try again.', error),
        );
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Failed to search YouTube.',
          error,
        ),
      );
    }
  }

  private async fetchVideoDetails(
    videoIds: string[],
    apiKey: string,
  ): Promise<Map<string, YTVideoDetailsItem>> {
    const detailsMap = new Map<string, YTVideoDetailsItem>();
    const videosUrl = new URL(YOUTUBE_VIDEOS_URL);
    videosUrl.searchParams.set('part', 'contentDetails,snippet');
    videosUrl.searchParams.set('id', videoIds.join(','));
    videosUrl.searchParams.set('key', apiKey);

    const response = await this.fetchImpl(videosUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return detailsMap;
    }

    const data = (await response.json()) as YTVideosResponse;
    for (const item of data.items ?? []) {
      if (item.id) {
        detailsMap.set(item.id, item);
      }
    }
    return detailsMap;
  }

  private async mapHttpError(response: Response): Promise<AppError> {
    let apiMessage = `YouTube API returned HTTP ${response.status}.`;
    try {
      const payload = (await response.json()) as YTSearchResponse;
      if (payload.error?.message) {
        apiMessage = payload.error.message;
      }
    } catch {
      // Keep status-based fallback message when body is non-JSON.
    }

    if (response.status === 403) {
      return createAppError(
        'API_ERROR',
        `YouTube Data API v3 access denied (HTTP 403): ${apiMessage}. Enable YouTube Data API v3 in Google Cloud Console and allow localhost/LAN HTTP referrers, or paste a YouTube URL directly in the fallback box.`,
      );
    }
    return createAppError('API_ERROR', apiMessage);
  }
}

export const youtubeSearchService = new YouTubeSearchService();
