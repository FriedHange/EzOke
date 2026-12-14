import { storageRepository, type StorageRepository } from '@/core/storage/StorageRepository';
import { createAppError, err, ok, type Result } from '@/types/result';
import type { LyricsDocument } from '@/types/lyrics';
import { isYouTubeSource, type Track } from '@/types/track';
import {
  betterLyricsProvider,
  BetterLyricsProvider,
  unisonProvider,
  UnisonProvider,
} from './BetterLyricsProvider';
import { parseLrc } from './lrcParser';
import { stripParentheticalsFromDocument } from './parentheticalFilter';
import { lrclibProvider, LrclibProvider } from './LrclibProvider';
import type { LyricsCandidate, LyricsStructuredQuery } from './LyricsProvider';
import { proxyLyricsProvider, ProxyLyricsProvider } from './ProxyLyricsProvider';
import { parseYouTubeSongTitle } from './titleParser';

export interface ResolveLyricsOptions {
  pairedLrcText?: string;
  forceRefresh?: boolean;
}

export interface LyricsServiceDependencies {
  storage?: StorageRepository;
  betterLyrics?: BetterLyricsProvider | null;
  unison?: UnisonProvider | null;
  lrclib?: LrclibProvider;
  proxy?: ProxyLyricsProvider;
}

const GENERIC_ARTIST_NAMES = new Set(['local file', 'unknown', 'unknown artist', 'youtube', '']);

function isMeaningfulArtist(artist: string): boolean {
  return !GENERIC_ARTIST_NAMES.has(artist.trim().toLowerCase());
}

function hasWordTiming(doc: LyricsDocument): boolean {
  return doc.lines.some((line) => Array.isArray(line.words) && line.words.length > 0);
}

export class LyricsService {
  private readonly storage: StorageRepository;
  private readonly betterLyrics: BetterLyricsProvider | null;
  private readonly unison: UnisonProvider | null;
  private readonly lrclib: LrclibProvider;
  private readonly proxy: ProxyLyricsProvider;

  constructor(deps?: LyricsServiceDependencies) {
    this.storage = deps?.storage ?? storageRepository;
    // Enable Better Lyrics TTML & Unison by default on the app singleton, while preserving
    // isolated unit tests that inject only lrclib/proxy mocks.
    const useDefaultRemoteProviders = deps === undefined;
    this.betterLyrics =
      deps?.betterLyrics !== undefined
        ? deps.betterLyrics
        : useDefaultRemoteProviders
          ? betterLyricsProvider
          : null;
    this.unison =
      deps?.unison !== undefined
        ? deps.unison
        : useDefaultRemoteProviders
          ? unisonProvider
          : null;
    this.lrclib = deps?.lrclib ?? lrclibProvider;
    this.proxy = deps?.proxy ?? proxyLyricsProvider;
  }

  private async tryBetterLyricsAndUnison(
    attempts: Array<{ title: string; artist: string; album?: string }>,
    durationSec?: number,
    videoId?: string,
  ): Promise<{ doc: LyricsDocument | null; offlineError?: Result<LyricsDocument | null> }> {
    // 1. Better Lyrics API (word/syllable-level TTML)
    if (this.betterLyrics) {
      for (const pair of attempts) {
        const res = await this.betterLyrics.getExact({
          title: pair.title,
          artist: pair.artist,
          album: pair.album,
          durationSec,
        });
        if (res.ok && res.value && res.value.isSynced && res.value.lines.length > 0) {
          return { doc: res.value };
        }
        if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, offlineError: res };
        }
      }
    }

    // 2. Unison (community-synced strictly by YouTube videoId)
    if (this.unison && videoId) {
      const primary = attempts[0];
      const byVid = await this.unison.getByMetadataOrVideo({
        videoId,
        title: primary?.title ?? '',
        artist: primary?.artist ?? '',
        durationSec,
      });
      if (byVid.ok && byVid.value && byVid.value.isSynced && byVid.value.lines.length > 0) {
        return { doc: byVid.value };
      }
      if (!byVid.ok && byVid.error.code === 'NETWORK_OFFLINE') {
        return { doc: null, offlineError: byVid };
      }
    }

    return { doc: null };
  }

  private async tryUpgradeToWordSynced(
    doc: LyricsDocument,
    durationSec?: number,
    alreadyTriedPairs?: Set<string>,
  ): Promise<LyricsDocument | null> {
    if (hasWordTiming(doc) || !this.betterLyrics) {
      return null;
    }
    const title = doc.title.trim();
    const artist = doc.artist.trim();
    if (!title || !isMeaningfulArtist(artist)) {
      return null;
    }
    const pairKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    if (alreadyTriedPairs?.has(pairKey)) {
      return null;
    }
    alreadyTriedPairs?.add(pairKey);

    const blRes = await this.betterLyrics.getExact({
      title,
      artist,
      album: doc.album,
      durationSec,
    });
    if (blRes.ok && blRes.value && blRes.value.isSynced && hasWordTiming(blRes.value)) {
      return blRes.value;
    }
    return null;
  }

  /**
   * Resolve lyrics using a word-sync-first priority chain:
   * 1) IndexedDB cache -> 2) paired local .lrc -> 3) Better Lyrics TTML (word/syllable) ->
   * 4) Unison (videoId / metadata) -> 5) LRCLIB exact -> 6) LRCLIB fuzzy search -> 7) Proxy.
   */
  async resolveLyrics(
    track: Track,
    options?: ResolveLyricsOptions,
  ): Promise<Result<LyricsDocument | null>> {
    // Step 1: IndexedDB Cache
    if (!options?.forceRefresh) {
      try {
        const cached = await this.storage.getLyricsByTrackId(track.id);
        if (cached) {
          const cleanedCached = stripParentheticalsFromDocument(cached);
          if (
            cleanedCached.isSynced &&
            !hasWordTiming(cleanedCached) &&
            cleanedCached.source === 'lrclib' &&
            this.betterLyrics
          ) {
            const upgraded = await this.tryUpgradeToWordSynced(
              cleanedCached,
              track.durationMs > 0 ? track.durationMs / 1000 : undefined,
            );
            if (upgraded) {
              return this.saveTrackLyrics(track, upgraded);
            }
          }
          return ok(cleanedCached);
        }
      } catch (error) {
        return err(createAppError('STORAGE_ERROR', 'Failed to read cached lyrics.', error));
      }
    }

    // Step 2: Paired local .lrc text
    if (options?.pairedLrcText && options.pairedLrcText.trim().length > 0) {
      const parsedLocal = parseLrc(options.pairedLrcText, {
        id: track.id,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        source: 'local-file',
      });
      return this.saveTrackLyrics(track, parsedLocal);
    }

    const durationSec = track.durationMs > 0 ? track.durationMs / 1000 : undefined;
    const attemptedBetterLyricsPairs = new Set<string>();
    let lastNetworkError: Result<LyricsDocument | null> | null = null;

    if (isYouTubeSource(track.sourceType)) {
      const parsed = parseYouTubeSongTitle(track.title, track.artist);
      const exactAttempts: Array<{ title: string; artist: string }> = [
        ...(parsed.artist ? [{ title: parsed.title, artist: parsed.artist }] : []),
        ...(parsed.swapped ? [parsed.swapped] : []),
      ];

      // When YouTubeSearchService has already split title/artist, also try track.title + track.artist
      if (!parsed.artist && isMeaningfulArtist(track.artist) && parsed.title) {
        exactAttempts.push(
          { title: parsed.title, artist: track.artist.trim() },
          { title: track.artist.trim(), artist: parsed.title },
        );
      }

      // Step 3 (YouTube): Better Lyrics TTML & Unison (word/syllable sync first)
      if (exactAttempts.length > 0 || track.youtubeVideoId) {
        for (const pair of exactAttempts) {
          attemptedBetterLyricsPairs.add(`${pair.title.trim().toLowerCase()}::${pair.artist.trim().toLowerCase()}`);
        }
        const blRes = await this.tryBetterLyricsAndUnison(
          exactAttempts,
          durationSec,
          track.youtubeVideoId,
        );
        if (blRes.offlineError) {
          return blRes.offlineError;
        }
        if (blRes.doc) {
          return this.saveTrackLyrics(track, blRes.doc);
        }
      }

      // Step 4 (YouTube): LRCLIB Exact Match on primary then swapped song/artist pairs
      for (const pair of exactAttempts) {
        const exactResult = await this.lrclib.getExact({
          title: pair.title,
          artist: pair.artist,
          durationSec,
        });
        if (exactResult.ok && exactResult.value) {
          const upgraded = await this.tryUpgradeToWordSynced(
            exactResult.value,
            durationSec,
            attemptedBetterLyricsPairs,
          );
          return this.saveTrackLyrics(track, upgraded ?? exactResult.value);
        }
        if (!exactResult.ok) {
          lastNetworkError = exactResult;
          if (exactResult.error.code === 'NETWORK_OFFLINE') {
            return exactResult;
          }
        }
      }

      // Step 5 (YouTube): LRCLIB Fuzzy Search on clean query
      const fallbackSearchQuery =
        !parsed.artist && isMeaningfulArtist(track.artist)
          ? `${track.artist.trim()} ${parsed.cleanQuery}`.trim()
          : parsed.cleanQuery;
      if (fallbackSearchQuery.trim().length > 0) {
        const searchResult = await this.lrclib.search(fallbackSearchQuery, durationSec);
        if (searchResult.ok && searchResult.value.length > 0) {
          const candidateDoc = searchResult.value[0].document;
          const upgraded = await this.tryUpgradeToWordSynced(
            candidateDoc,
            durationSec,
            attemptedBetterLyricsPairs,
          );
          return this.saveTrackLyrics(track, upgraded ?? candidateDoc);
        }
        if (!searchResult.ok) {
          lastNetworkError = searchResult;
          if (searchResult.error.code === 'NETWORK_OFFLINE') {
            return searchResult;
          }
        }
      }

      // Step 6 (YouTube): Optional Proxy Fallback
      if (this.proxy.isConfigured()) {
        const proxyResult = await this.proxy.getExact({
          title: parsed.title,
          artist: parsed.artist,
          durationSec,
        });
        if (proxyResult.ok && proxyResult.value) {
          return this.saveTrackLyrics(track, proxyResult.value);
        }
        if (!proxyResult.ok && !lastNetworkError) {
          lastNetworkError = proxyResult;
        }
      }

      if (lastNetworkError) {
        return lastNetworkError;
      }
      return ok(null);
    }

    const hasArtist = isMeaningfulArtist(track.artist);

    // Step 3 (Local/Remote): Better Lyrics TTML & Unison
    if (hasArtist && track.title.trim().length > 0) {
      const blRes = await this.tryBetterLyricsAndUnison(
        [{ title: track.title, artist: track.artist, album: track.album }],
        durationSec,
      );
      if (blRes.offlineError) {
        return blRes.offlineError;
      }
      if (blRes.doc) {
        return this.saveTrackLyrics(track, blRes.doc);
      }
    }

    // Step 4 (Local/Remote): LRCLIB Exact Match
    if (hasArtist && track.title.trim().length > 0) {
      const exactResult = await this.lrclib.getExact({
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationSec,
      });

      if (exactResult.ok && exactResult.value) {
        const upgraded = await this.tryUpgradeToWordSynced(
          exactResult.value,
          durationSec,
          attemptedBetterLyricsPairs,
        );
        return this.saveTrackLyrics(track, upgraded ?? exactResult.value);
      }
      if (!exactResult.ok) {
        lastNetworkError = exactResult;
        if (exactResult.error.code === 'NETWORK_OFFLINE') {
          return exactResult;
        }
      }
    }

    // Step 5: LRCLIB Fuzzy Search
    const searchQuery = hasArtist ? `${track.artist} ${track.title}` : track.title;
    if (searchQuery.trim().length > 0) {
      const searchResult = await this.lrclib.search(searchQuery, durationSec);
      if (searchResult.ok && searchResult.value.length > 0) {
        const bestCandidate = searchResult.value[0];
        const upgraded = await this.tryUpgradeToWordSynced(
          bestCandidate.document,
          durationSec,
          attemptedBetterLyricsPairs,
        );
        return this.saveTrackLyrics(track, upgraded ?? bestCandidate.document);
      }
      if (!searchResult.ok) {
        lastNetworkError = searchResult;
        if (searchResult.error.code === 'NETWORK_OFFLINE') {
          return searchResult;
        }
      }
    }

    // Step 6: Optional Proxy Fallback
    if (this.proxy.isConfigured()) {
      const proxyResult = await this.proxy.getExact({
        title: track.title,
        artist: hasArtist ? track.artist : '',
        album: track.album,
        durationSec,
      });
      if (proxyResult.ok && proxyResult.value) {
        return this.saveTrackLyrics(track, proxyResult.value);
      }
      if (!proxyResult.ok && !lastNetworkError) {
        lastNetworkError = proxyResult;
      }
    }

    if (lastNetworkError) {
      return lastNetworkError;
    }

    return ok(null);
  }

  /**
   * Search candidate lyrics for manual selection in LyricsSearchModal.
   * Surfaces Better Lyrics word/syllable TTML candidates first, then line-synced, then plain.
   */
  async searchCandidates(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    const [blResult, lrclibResult] = await Promise.all([
      this.betterLyrics
        ? this.betterLyrics.search(query, durationSec, structured)
        : Promise.resolve(ok([])),
      this.lrclib.search(query, durationSec),
    ]);

    const combined: LyricsCandidate[] = [];
    if (blResult.ok && blResult.value.length > 0) {
      combined.push(...blResult.value);
    }

    const sortCandidates = (items: LyricsCandidate[]) => {
      items.sort((a, b) => {
        const aTier = hasWordTiming(a.document) ? 2 : a.isSynced ? 1 : 0;
        const bTier = hasWordTiming(b.document) ? 2 : b.isSynced ? 1 : 0;
        if (aTier !== bTier) {
          return bTier - aTier;
        }
        if (typeof durationSec === 'number' && Number.isFinite(durationSec)) {
          const aDelta =
            typeof a.durationSec === 'number' && Number.isFinite(a.durationSec)
              ? Math.abs(a.durationSec - durationSec)
              : Number.POSITIVE_INFINITY;
          const bDelta =
            typeof b.durationSec === 'number' && Number.isFinite(b.durationSec)
              ? Math.abs(b.durationSec - durationSec)
              : Number.POSITIVE_INFINITY;
          if (aDelta !== bDelta) {
            return aDelta - bDelta;
          }
        }
        return 0;
      });
    };

    if (lrclibResult.ok) {
      combined.push(...lrclibResult.value);
      sortCandidates(combined);
      if (combined.length > 0 || !this.proxy.isConfigured()) {
        return ok(combined);
      }
      return this.proxy.search(query, durationSec);
    }

    if (combined.length > 0) {
      sortCandidates(combined);
      return ok(combined);
    }

    if (this.proxy.isConfigured() && lrclibResult.error.code !== 'NETWORK_OFFLINE') {
      return this.proxy.search(query, durationSec);
    }

    return lrclibResult;
  }

  /**
   * Bind and persist a LyricsDocument to a track in IndexedDB.
   */
  async saveTrackLyrics(track: Track, doc: LyricsDocument): Promise<Result<LyricsDocument>> {
    const cleanedDoc = stripParentheticalsFromDocument(doc);
    const normalized: LyricsDocument = {
      ...cleanedDoc,
      id: track.id,
      trackId: track.id,
      title: cleanedDoc.title || track.title,
      artist: cleanedDoc.artist || track.artist,
      ...((cleanedDoc.album ?? track.album) ? { album: cleanedDoc.album ?? track.album } : {}),
      ...(typeof cleanedDoc.durationSec === 'number' &&
      Number.isFinite(cleanedDoc.durationSec) &&
      cleanedDoc.durationSec > 0
        ? { durationSec: Math.round(cleanedDoc.durationSec) }
        : {}),
      updatedAt: Date.now(),
    };

    try {
      await this.storage.saveLyrics(normalized);
      return ok(normalized);
    } catch (error) {
      return err(createAppError('STORAGE_ERROR', 'Failed to persist lyrics in cache.', error));
    }
  }
}

export const lyricsService = new LyricsService();
