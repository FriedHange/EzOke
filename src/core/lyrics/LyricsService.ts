import { storageRepository, type StorageRepository } from '@/core/storage/StorageRepository';
import { createAppError, err, ok, type Result } from '@/types/result';
import { LYRICS_SOURCE_PRIORITY, type LyricsDocument } from '@/types/lyrics';
import { isYouTubeSource, type Track } from '@/types/track';
import {
  betterLyricsLegatoProvider,
  BetterLyricsLegatoProvider,
  betterLyricsPortatoProvider,
  BetterLyricsPortatoProvider,
  betterLyricsProvider,
  BetterLyricsProvider,
  biniLyricsProvider,
  BiniLyricsProvider,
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
  unison?: UnisonProvider | null;
  portato?: BetterLyricsPortatoProvider | null;
  betterLyrics?: BetterLyricsProvider | null;
  biniLyrics?: BiniLyricsProvider | null;
  lrclib?: LrclibProvider;
  legato?: BetterLyricsLegatoProvider | null;
  proxy?: ProxyLyricsProvider;
}

interface QueryAttempt {
  title: string;
  artist: string;
  album?: string;
}

const GENERIC_ARTIST_NAMES = new Set(['local file', 'unknown', 'unknown artist', 'youtube', '']);

function isMeaningfulArtist(artist: string): boolean {
  return !GENERIC_ARTIST_NAMES.has(artist.trim().toLowerCase());
}

function hasWordTiming(doc: LyricsDocument): boolean {
  return doc.lines.some((line) => Array.isArray(line.words) && line.words.length > 0);
}

function hasUsableLines(doc: LyricsDocument | null | undefined): doc is LyricsDocument {
  return Boolean(doc && (doc.lines.length > 0 || doc.plainText?.trim()));
}

export class LyricsService {
  private readonly storage: StorageRepository;
  private readonly unison: UnisonProvider | null;
  private readonly portato: BetterLyricsPortatoProvider | null;
  private readonly betterLyrics: BetterLyricsProvider | null;
  private readonly biniLyrics: BiniLyricsProvider | null;
  private readonly lrclib: LrclibProvider;
  private readonly legato: BetterLyricsLegatoProvider | null;
  private readonly proxy: ProxyLyricsProvider;

  constructor(deps?: LyricsServiceDependencies) {
    this.storage = deps?.storage ?? storageRepository;
    // Enable the full 6-source hierarchy by default on the app singleton, while preserving
    // isolated unit tests that inject only lrclib/proxy mocks.
    const useDefaultRemoteProviders = deps === undefined;
    this.unison =
      deps?.unison !== undefined
        ? deps.unison
        : useDefaultRemoteProviders
          ? unisonProvider
          : null;
    this.portato =
      deps?.portato !== undefined
        ? deps.portato
        : useDefaultRemoteProviders
          ? betterLyricsPortatoProvider
          : null;
    this.betterLyrics =
      deps?.betterLyrics !== undefined
        ? deps.betterLyrics
        : useDefaultRemoteProviders
          ? betterLyricsProvider
          : null;
    this.biniLyrics =
      deps?.biniLyrics !== undefined
        ? deps.biniLyrics
        : useDefaultRemoteProviders
          ? biniLyricsProvider
          : null;
    this.lrclib = deps?.lrclib ?? lrclibProvider;
    this.legato =
      deps?.legato !== undefined
        ? deps.legato
        : useDefaultRemoteProviders
          ? betterLyricsLegatoProvider
          : null;
    this.proxy = deps?.proxy ?? proxyLyricsProvider;
  }

  /**
   * Walk tiers 1 -> 4 in strict hierarchy order:
   * 1) Unison -> 2) Better Lyrics Portato -> 3) Better Lyrics -> 4) BiniLyrics.
   */
  private async tryPrimaryHierarchy(
    attempts: QueryAttempt[],
    durationSec?: number,
    videoId?: string,
  ): Promise<{
    doc: LyricsDocument | null;
    plainFallback: LyricsDocument | null;
    offlineError?: Result<LyricsDocument | null>;
  }> {
    let plainFallback: LyricsDocument | null = null;

    // Tier 1: Unison (by videoId first when available, then by song/artist metadata)
    if (this.unison) {
      if (videoId) {
        const primary = attempts[0];
        const byVid = await this.unison.getByMetadataOrVideo({
          videoId,
          title: primary?.title ?? '',
          artist: primary?.artist ?? '',
          album: primary?.album,
          durationSec,
        });
        if (!byVid.ok && byVid.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, plainFallback, offlineError: byVid };
        }
        if (byVid.ok && hasUsableLines(byVid.value)) {
          if (byVid.value.isSynced) {
            return { doc: byVid.value, plainFallback };
          }
          if (!plainFallback) {
            plainFallback = byVid.value;
          }
        }
      }

      const metadataAttempts = videoId ? attempts.slice(1) : attempts;
      for (const pair of metadataAttempts) {
        const res = await this.unison.getExact({
          title: pair.title,
          artist: pair.artist,
          album: pair.album,
          durationSec,
        });
        if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, plainFallback, offlineError: res };
        }
        if (res.ok && hasUsableLines(res.value)) {
          if (res.value.isSynced) {
            return { doc: res.value, plainFallback };
          }
          if (!plainFallback) {
            plainFallback = res.value;
          }
        }
      }
    }

    // Tier 2: Better Lyrics Portato (QQ Music QRC word-sync)
    if (this.portato) {
      for (const pair of attempts) {
        const res = await this.portato.getExact({
          title: pair.title,
          artist: pair.artist,
          album: pair.album,
          durationSec,
        });
        if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, plainFallback, offlineError: res };
        }
        if (res.ok && hasUsableLines(res.value)) {
          if (res.value.isSynced) {
            return { doc: res.value, plainFallback };
          }
          if (!plainFallback) {
            plainFallback = res.value;
          }
        }
      }
    }

    // Tier 3: Better Lyrics (TTML word/syllable sync)
    if (this.betterLyrics) {
      for (const pair of attempts) {
        const res = await this.betterLyrics.getExact({
          title: pair.title,
          artist: pair.artist,
          album: pair.album,
          durationSec,
        });
        if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, plainFallback, offlineError: res };
        }
        if (res.ok && hasUsableLines(res.value)) {
          if (res.value.isSynced) {
            return { doc: res.value, plainFallback };
          }
          if (!plainFallback) {
            plainFallback = res.value;
          }
        }
      }
    }

    // Tier 4: BiniLyrics (Binimum TTML + LyricsPlus)
    if (this.biniLyrics) {
      for (const pair of attempts) {
        const res = await this.biniLyrics.getExact({
          title: pair.title,
          artist: pair.artist,
          album: pair.album,
          durationSec,
        });
        if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
          return { doc: null, plainFallback, offlineError: res };
        }
        if (res.ok && hasUsableLines(res.value)) {
          if (res.value.isSynced) {
            return { doc: res.value, plainFallback };
          }
          if (!plainFallback) {
            plainFallback = res.value;
          }
        }
      }
    }

    return { doc: null, plainFallback };
  }

  /**
   * Tier 6: Better Lyrics Legato (Kugou line-synced LRC via Better Lyrics).
   */
  private async tryLegato(
    attempts: QueryAttempt[],
    durationSec?: number,
  ): Promise<{
    doc: LyricsDocument | null;
    plainFallback: LyricsDocument | null;
    offlineError?: Result<LyricsDocument | null>;
  }> {
    let plainFallback: LyricsDocument | null = null;
    if (!this.legato) {
      return { doc: null, plainFallback };
    }

    for (const pair of attempts) {
      const res = await this.legato.getExact({
        title: pair.title,
        artist: pair.artist,
        album: pair.album,
        durationSec,
      });
      if (!res.ok && res.error.code === 'NETWORK_OFFLINE') {
        return { doc: null, plainFallback, offlineError: res };
      }
      if (res.ok && hasUsableLines(res.value)) {
        if (res.value.isSynced) {
          return { doc: res.value, plainFallback };
        }
        if (!plainFallback) {
          plainFallback = res.value;
        }
      }
    }

    return { doc: null, plainFallback };
  }

  /**
   * When a line-synced match (e.g. from LRCLib) exposes cleaner title/artist metadata,
   * attempt to upgrade to word-synced lyrics by walking tiers 1 -> 4 in hierarchy order.
   */
  private async tryUpgradeToWordSynced(
    doc: LyricsDocument,
    durationSec?: number,
    alreadyTriedPairs?: Set<string>,
  ): Promise<LyricsDocument | null> {
    if (
      hasWordTiming(doc) ||
      (!this.unison && !this.portato && !this.betterLyrics && !this.biniLyrics)
    ) {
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

    const query = {
      title,
      artist,
      album: doc.album,
      durationSec,
    };

    const wordProviders = [this.unison, this.portato, this.betterLyrics, this.biniLyrics];
    for (const provider of wordProviders) {
      if (!provider) {
        continue;
      }
      const res = await provider.getExact(query);
      if (res.ok && res.value && res.value.isSynced && hasWordTiming(res.value)) {
        return res.value;
      }
    }

    return null;
  }

  /**
   * Resolve lyrics using the strict 6-source hierarchy:
   * Local cache -> paired .lrc ->
   * 1) Unison -> 2) Better Lyrics Portato -> 3) Better Lyrics ->
   * 4) BiniLyrics -> 5) LRCLib -> 6) Better Lyrics Legato -> (optional) Proxy.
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
            (cleanedCached.source === 'lrclib' ||
              cleanedCached.source === 'better-lyrics-legato') &&
            (this.unison || this.portato || this.betterLyrics || this.biniLyrics)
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
    const attemptedPairs = new Set<string>();
    let lastNetworkError: Result<LyricsDocument | null> | null = null;
    let plainFallback: LyricsDocument | null = null;

    const recordAttemptedPairs = (pairs: QueryAttempt[]) => {
      for (const pair of pairs) {
        attemptedPairs.add(`${pair.title.trim().toLowerCase()}::${pair.artist.trim().toLowerCase()}`);
      }
    };

    if (isYouTubeSource(track.sourceType)) {
      const parsed = parseYouTubeSongTitle(track.title, track.artist);
      const exactAttempts: QueryAttempt[] = [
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

      // Tiers 1 -> 4: Unison -> Portato -> Better Lyrics -> BiniLyrics
      if (exactAttempts.length > 0 || track.youtubeVideoId) {
        recordAttemptedPairs(exactAttempts);
        const primaryRes = await this.tryPrimaryHierarchy(
          exactAttempts,
          durationSec,
          track.youtubeVideoId,
        );
        if (primaryRes.offlineError) {
          return primaryRes.offlineError;
        }
        if (primaryRes.doc) {
          return this.saveTrackLyrics(track, primaryRes.doc);
        }
        if (primaryRes.plainFallback && !plainFallback) {
          plainFallback = primaryRes.plainFallback;
        }
      }

      // Tier 5a: LRCLib Exact Match on primary then swapped song/artist pairs
      for (const pair of exactAttempts) {
        const exactResult = await this.lrclib.getExact({
          title: pair.title,
          artist: pair.artist,
          durationSec,
        });
        if (exactResult.ok && hasUsableLines(exactResult.value)) {
          if (exactResult.value.isSynced) {
            const upgraded = await this.tryUpgradeToWordSynced(
              exactResult.value,
              durationSec,
              attemptedPairs,
            );
            return this.saveTrackLyrics(track, upgraded ?? exactResult.value);
          }
          if (!plainFallback) {
            plainFallback = exactResult.value;
          }
        }
        if (!exactResult.ok) {
          lastNetworkError = exactResult;
          if (exactResult.error.code === 'NETWORK_OFFLINE') {
            return exactResult;
          }
        }
      }

      // Tier 5b: LRCLib Fuzzy Search on clean query
      const fallbackSearchQuery =
        !parsed.artist && isMeaningfulArtist(track.artist)
          ? `${track.artist.trim()} ${parsed.cleanQuery}`.trim()
          : parsed.cleanQuery;
      if (fallbackSearchQuery.trim().length > 0) {
        const searchResult = await this.lrclib.search(fallbackSearchQuery, durationSec);
        if (searchResult.ok && searchResult.value.length > 0) {
          const candidateDoc = searchResult.value[0].document;
          if (candidateDoc.isSynced) {
            const upgraded = await this.tryUpgradeToWordSynced(
              candidateDoc,
              durationSec,
              attemptedPairs,
            );
            return this.saveTrackLyrics(track, upgraded ?? candidateDoc);
          }
          if (!plainFallback && hasUsableLines(candidateDoc)) {
            plainFallback = candidateDoc;
          }
        }
        if (!searchResult.ok) {
          lastNetworkError = searchResult;
          if (searchResult.error.code === 'NETWORK_OFFLINE') {
            return searchResult;
          }
        }
      }

      // Tier 6: Better Lyrics Legato (Kugou LRC)
      if (exactAttempts.length > 0) {
        const legatoRes = await this.tryLegato(exactAttempts, durationSec);
        if (legatoRes.offlineError) {
          return legatoRes.offlineError;
        }
        if (legatoRes.doc) {
          return this.saveTrackLyrics(track, legatoRes.doc);
        }
        if (legatoRes.plainFallback && !plainFallback) {
          plainFallback = legatoRes.plainFallback;
        }
      }

      // Tier 7: Optional Proxy Fallback
      if (this.proxy.isConfigured()) {
        const proxyResult = await this.proxy.getExact({
          title: parsed.title,
          artist: parsed.artist,
          durationSec,
        });
        if (proxyResult.ok && hasUsableLines(proxyResult.value)) {
          if (proxyResult.value.isSynced) {
            return this.saveTrackLyrics(track, proxyResult.value);
          }
          if (!plainFallback) {
            plainFallback = proxyResult.value;
          }
        }
        if (!proxyResult.ok && !lastNetworkError) {
          lastNetworkError = proxyResult;
        }
      }

      if (plainFallback) {
        return this.saveTrackLyrics(track, plainFallback);
      }
      if (lastNetworkError) {
        return lastNetworkError;
      }
      return ok(null);
    }

    const hasArtist = isMeaningfulArtist(track.artist);
    const localAttempts: QueryAttempt[] =
      hasArtist && track.title.trim().length > 0
        ? [{ title: track.title, artist: track.artist, album: track.album }]
        : [];

    // Tiers 1 -> 4 (Local/Remote): Unison -> Portato -> Better Lyrics -> BiniLyrics
    if (localAttempts.length > 0) {
      recordAttemptedPairs(localAttempts);
      const primaryRes = await this.tryPrimaryHierarchy(localAttempts, durationSec);
      if (primaryRes.offlineError) {
        return primaryRes.offlineError;
      }
      if (primaryRes.doc) {
        return this.saveTrackLyrics(track, primaryRes.doc);
      }
      if (primaryRes.plainFallback && !plainFallback) {
        plainFallback = primaryRes.plainFallback;
      }
    }

    // Tier 5a (Local/Remote): LRCLib Exact Match
    if (localAttempts.length > 0) {
      const exactResult = await this.lrclib.getExact({
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationSec,
      });

      if (exactResult.ok && hasUsableLines(exactResult.value)) {
        if (exactResult.value.isSynced) {
          const upgraded = await this.tryUpgradeToWordSynced(
            exactResult.value,
            durationSec,
            attemptedPairs,
          );
          return this.saveTrackLyrics(track, upgraded ?? exactResult.value);
        }
        if (!plainFallback) {
          plainFallback = exactResult.value;
        }
      }
      if (!exactResult.ok) {
        lastNetworkError = exactResult;
        if (exactResult.error.code === 'NETWORK_OFFLINE') {
          return exactResult;
        }
      }
    }

    // Tier 5b: LRCLib Fuzzy Search
    const searchQuery = hasArtist ? `${track.artist} ${track.title}` : track.title;
    if (searchQuery.trim().length > 0) {
      const searchResult = await this.lrclib.search(searchQuery, durationSec);
      if (searchResult.ok && searchResult.value.length > 0) {
        const bestCandidate = searchResult.value[0];
        if (bestCandidate.document.isSynced) {
          const upgraded = await this.tryUpgradeToWordSynced(
            bestCandidate.document,
            durationSec,
            attemptedPairs,
          );
          return this.saveTrackLyrics(track, upgraded ?? bestCandidate.document);
        }
        if (!plainFallback && hasUsableLines(bestCandidate.document)) {
          plainFallback = bestCandidate.document;
        }
      }
      if (!searchResult.ok) {
        lastNetworkError = searchResult;
        if (searchResult.error.code === 'NETWORK_OFFLINE') {
          return searchResult;
        }
      }
    }

    // Tier 6: Better Lyrics Legato (Kugou LRC)
    if (localAttempts.length > 0) {
      const legatoRes = await this.tryLegato(localAttempts, durationSec);
      if (legatoRes.offlineError) {
        return legatoRes.offlineError;
      }
      if (legatoRes.doc) {
        return this.saveTrackLyrics(track, legatoRes.doc);
      }
      if (legatoRes.plainFallback && !plainFallback) {
        plainFallback = legatoRes.plainFallback;
      }
    }

    // Tier 7: Optional Proxy Fallback
    if (this.proxy.isConfigured()) {
      const proxyResult = await this.proxy.getExact({
        title: track.title,
        artist: hasArtist ? track.artist : '',
        album: track.album,
        durationSec,
      });
      if (proxyResult.ok && hasUsableLines(proxyResult.value)) {
        if (proxyResult.value.isSynced) {
          return this.saveTrackLyrics(track, proxyResult.value);
        }
        if (!plainFallback) {
          plainFallback = proxyResult.value;
        }
      }
      if (!proxyResult.ok && !lastNetworkError) {
        lastNetworkError = proxyResult;
      }
    }

    if (plainFallback) {
      return this.saveTrackLyrics(track, plainFallback);
    }

    if (lastNetworkError) {
      return lastNetworkError;
    }

    return ok(null);
  }

  /**
   * Search candidate lyrics across all 6 sources in parallel for manual selection.
   * Orders results by sync quality (word-sync > line-sync > plain), then strictly by
   * the 6-source hierarchy (Unison -> Portato -> Better Lyrics -> BiniLyrics -> LRCLib -> Legato),
   * then by closest duration match.
   */
  async searchCandidates(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>> {
    const [
      unisonResult,
      portatoResult,
      betterLyricsResult,
      biniResult,
      lrclibResult,
      legatoResult,
    ] = await Promise.all([
      this.unison ? this.unison.search(query, durationSec, structured) : Promise.resolve(ok([])),
      this.portato ? this.portato.search(query, durationSec, structured) : Promise.resolve(ok([])),
      this.betterLyrics
        ? this.betterLyrics.search(query, durationSec, structured)
        : Promise.resolve(ok([])),
      this.biniLyrics
        ? this.biniLyrics.search(query, durationSec, structured)
        : Promise.resolve(ok([])),
      this.lrclib.search(query, durationSec),
      this.legato ? this.legato.search(query, durationSec, structured) : Promise.resolve(ok([])),
    ]);

    const combined: LyricsCandidate[] = [];
    const seen = new Set<string>();
    const contentFingerprint = (doc: LyricsDocument): string => {
      const lines = doc.lines;
      if (lines.length === 0) {
        return `plain:${(doc.plainText ?? '').trim().slice(0, 80).toLowerCase()}`;
      }
      const first = lines[0]!;
      const mid = lines[Math.floor(lines.length / 2)]!;
      const last = lines[lines.length - 1]!;
      return [
        lines.length,
        `${Math.round(first.timeMs / 250)}:${first.text.trim().toLowerCase()}`,
        `${Math.round(mid.timeMs / 250)}:${mid.text.trim().toLowerCase()}`,
        `${Math.round(last.timeMs / 250)}:${last.text.trim().toLowerCase()}`,
      ].join('|');
    };
    const addCandidates = (items: LyricsCandidate[]) => {
      for (const item of items) {
        const key = [
          item.source,
          item.isSynced ? '1' : '0',
          hasWordTiming(item.document) ? 'w' : 'l',
          contentFingerprint(item.document),
        ].join('::');
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        combined.push(item);
      }
    };

    const orderedResults = [
      unisonResult,
      portatoResult,
      betterLyricsResult,
      biniResult,
      lrclibResult,
      legatoResult,
    ];
    for (const res of orderedResults) {
      if (res.ok && res.value.length > 0) {
        addCandidates(res.value);
      }
    }

    // If the user typed both title + artist and got zero results (e.g. slight artist typo
    // like "Rob Daniel" vs "Rob Deniel", or a YouTube channel name), retry fuzzy providers with title only.
    const rawTitle = structured?.title?.trim() ?? '';
    const rawArtist = structured?.artist?.trim() ?? '';
    if (combined.length === 0 && rawTitle && rawArtist) {
      const titleOnlyStructured: LyricsStructuredQuery = {
        title: rawTitle,
        ...(structured?.videoId ? { videoId: structured.videoId } : {}),
      };
      const [fallbackUnison, fallbackBini, fallbackLrclib] = await Promise.all([
        this.unison
          ? this.unison.search(rawTitle, durationSec, titleOnlyStructured)
          : Promise.resolve(ok([])),
        this.biniLyrics
          ? this.biniLyrics.search(rawTitle, durationSec, titleOnlyStructured)
          : Promise.resolve(ok([])),
        this.lrclib.search(rawTitle, durationSec),
      ]);
      for (const fbRes of [fallbackUnison, fallbackBini, fallbackLrclib]) {
        if (fbRes.ok && fbRes.value.length > 0) {
          addCandidates(fbRes.value);
        }
      }
    }

    // If Portato/Better Lyrics/Legato returned nothing (either because artist was omitted or had a typo),
    // use the canonical title+artist from Unison/BiniLyrics/LRCLib to query them too.
    if (
      combined.length > 0 &&
      (!portatoResult.ok || portatoResult.value.length === 0) &&
      (!betterLyricsResult.ok || betterLyricsResult.value.length === 0) &&
      (!legatoResult.ok || legatoResult.value.length === 0)
    ) {
      const seed = combined.find(
        (item) =>
          item.title.trim() &&
          isMeaningfulArtist(item.artist) &&
          (!rawArtist || item.artist.trim().toLowerCase() !== rawArtist.toLowerCase()),
      );
      if (seed) {
        const inferredStructured: LyricsStructuredQuery = {
          title: seed.title.trim(),
          artist: seed.artist.trim(),
        };
        const [extraPortato, extraBetterLyrics, extraLegato] = await Promise.all([
          this.portato
            ? this.portato.search(query, durationSec, inferredStructured)
            : Promise.resolve(ok([])),
          this.betterLyrics
            ? this.betterLyrics.search(query, durationSec, inferredStructured)
            : Promise.resolve(ok([])),
          this.legato
            ? this.legato.search(query, durationSec, inferredStructured)
            : Promise.resolve(ok([])),
        ]);
        for (const extraRes of [extraPortato, extraBetterLyrics, extraLegato]) {
          if (extraRes.ok && extraRes.value.length > 0) {
            addCandidates(extraRes.value);
          }
        }
      }
    }

    const sortCandidates = (items: LyricsCandidate[]) => {
      items.sort((a, b) => {
        const aTier = hasWordTiming(a.document) ? 2 : a.isSynced ? 1 : 0;
        const bTier = hasWordTiming(b.document) ? 2 : b.isSynced ? 1 : 0;
        if (aTier !== bTier) {
          return bTier - aTier;
        }

        const aPriority = LYRICS_SOURCE_PRIORITY[a.source] ?? 99;
        const bPriority = LYRICS_SOURCE_PRIORITY[b.source] ?? 99;
        if (aPriority !== bPriority) {
          return aPriority - bPriority;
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

    if (combined.length > 0) {
      sortCandidates(combined);
      return ok(combined);
    }

    if (lrclibResult.ok) {
      if (!this.proxy.isConfigured()) {
        return ok([]);
      }
      return this.proxy.search(query, durationSec);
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
