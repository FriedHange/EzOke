import type {
  NonYouTubeAudioCandidate,
  NonYouTubeAudioProvider,
  UnifiedSearchTier,
} from '@/core/audio/NonYouTubeAudioProvider';
import {
  selfHostedCatalogProvider,
  SelfHostedCatalogProvider,
} from '@/core/audio/SelfHostedCatalogProvider';
import { parseLrc } from '@/core/lyrics/lrcParser';
import { lyricsService, type LyricsService } from '@/core/lyrics/LyricsService';
import { computeAutoDurationOffsetMs } from '@/core/lyrics/syncEngine';
import { parseYouTubeSongTitle } from '@/core/lyrics/titleParser';
import { storageRepository, type StorageRepository } from '@/core/storage/StorageRepository';
import {
  classifyBackingTitle,
  youtubeSearchService,
  type YouTubeSearchService,
} from '@/core/youtube/YouTubeSearchService';
import type { LyricsDocument } from '@/types/lyrics';
import type { AppError } from '@/types/result';
import type { Track } from '@/types/track';

export interface UnifiedSearchResultItem {
  tier: UnifiedSearchTier;
  track: Track;
  lyricsDoc?: LyricsDocument;
  customThemeReady: boolean;
  durationDeltaSec?: number;
  recommendedSyncOffsetMs?: number;
}

export interface UnifiedSearchOptions {
  includeTier3?: boolean;
  includeTier4?: boolean;
  localTracks?: Track[];
  selfHostedCatalogUrl?: string;
  maxResultsPerTier?: number;
}

export interface UnifiedSearchResponse {
  query: string;
  tier1: UnifiedSearchResultItem[];
  tier2: UnifiedSearchResultItem[];
  tier3: UnifiedSearchResultItem[];
  tier4: UnifiedSearchResultItem[];
  all: UnifiedSearchResultItem[];
  tierErrors: Partial<Record<UnifiedSearchTier, AppError>>;
}

export interface UnifiedSearchServiceDependencies {
  storage?: StorageRepository;
  lyrics?: LyricsService;
  youtube?: YouTubeSearchService;
  nonYouTubeProviders?: NonYouTubeAudioProvider[];
  selfHosted?: SelfHostedCatalogProvider;
}

function buildRemoteTrackSongCode(index: number): string {
  return String(90001 + index).padStart(5, '0');
}

function matchesLocalTrack(track: Track, rawQuery: string): boolean {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) {
    return true;
  }
  if (track.songCode.toLowerCase() === trimmed || track.songCode.startsWith(trimmed)) {
    return true;
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const haystack =
    `${track.songCode} ${track.title} ${track.artist} ${track.album ?? ''}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export class UnifiedSearchService {
  private readonly storage: StorageRepository;
  private readonly lyrics: LyricsService;
  private readonly youtube: YouTubeSearchService;
  private readonly nonYouTubeProviders: NonYouTubeAudioProvider[];

  constructor(deps?: UnifiedSearchServiceDependencies) {
    this.storage = deps?.storage ?? storageRepository;
    this.lyrics = deps?.lyrics ?? lyricsService;
    this.youtube = deps?.youtube ?? youtubeSearchService;
    this.nonYouTubeProviders = deps?.nonYouTubeProviders ?? [
      deps?.selfHosted ?? selfHostedCatalogProvider,
    ];
  }

  private async pairRemoteLyrics(
    candidate: NonYouTubeAudioCandidate,
    trackId: string,
  ): Promise<LyricsDocument | undefined> {
    if (candidate.rawLrc?.trim()) {
      return parseLrc(candidate.rawLrc, {
        id: trackId,
        trackId,
        title: candidate.title,
        artist: candidate.artist,
        album: candidate.album,
        source: 'local-file',
      });
    }

    const durationSec = candidate.durationMs > 0 ? candidate.durationMs / 1000 : undefined;
    const lyricsResult = await this.lyrics.searchCandidates(
      `${candidate.artist} ${candidate.title}`.trim(),
      durationSec,
    );
    if (!lyricsResult.ok || lyricsResult.value.length === 0) {
      return undefined;
    }

    const best = lyricsResult.value[0];
    return {
      ...best.document,
      id: trackId,
      trackId,
    };
  }

  private async pairYouTubeLyrics(track: Track): Promise<LyricsDocument | undefined> {
    const parsed = parseYouTubeSongTitle(track.title, track.artist);
    const durationSec = track.durationMs > 0 ? track.durationMs / 1000 : undefined;

    const candidateQueries: string[] = [];
    const pushUnique = (q: string) => {
      const trimmed = q.trim();
      if (trimmed && !candidateQueries.includes(trimmed)) {
        candidateQueries.push(trimmed);
      }
    };

    if (parsed.artist) {
      pushUnique(`${parsed.artist} ${parsed.title}`);
    }
    if (parsed.swapped) {
      pushUnique(`${parsed.swapped.artist} ${parsed.swapped.title}`);
    }
    const normArtist = track.artist.trim().toLowerCase();
    if (
      normArtist &&
      normArtist !== 'youtube' &&
      normArtist !== 'unknown artist' &&
      normArtist !== 'unknown' &&
      normArtist !== 'local file'
    ) {
      pushUnique(`${track.artist} ${parsed.title || track.title}`);
      pushUnique(`${parsed.title || track.title} ${track.artist}`);
    }
    if (parsed.cleanQuery) {
      pushUnique(parsed.cleanQuery);
    }

    for (const q of candidateQueries) {
      const res = await this.lyrics.searchCandidates(q, durationSec);
      if (res.ok && res.value.length > 0) {
        const syncedMatch = res.value.find(
          (item) => item.isSynced && item.document.lines.length > 0,
        );
        if (syncedMatch) {
          return {
            ...syncedMatch.document,
            id: track.id,
            trackId: track.id,
          };
        }
      }
    }

    return undefined;
  }

  private async searchTier1Local(
    query: string,
    providedTracks?: Track[],
  ): Promise<UnifiedSearchResultItem[]> {
    const tracks = providedTracks ?? (await this.storage.listTracks());
    return tracks
      .filter((track) => matchesLocalTrack(track, query))
      .map((track) => ({
        tier: 1 as const,
        track,
        customThemeReady:
          track.sourceType !== 'youtube-video' && track.sourceType !== 'local-video',
      }));
  }

  private async searchTier2NonYouTube(
    query: string,
    options?: UnifiedSearchOptions,
  ): Promise<{ items: UnifiedSearchResultItem[]; error?: AppError }> {
    const providers = options?.selfHostedCatalogUrl
      ? [
          new SelfHostedCatalogProvider({ catalogUrl: options.selfHostedCatalogUrl }),
          ...this.nonYouTubeProviders.filter((p) => !(p instanceof SelfHostedCatalogProvider)),
        ]
      : this.nonYouTubeProviders;

    const maxPerTier = options?.maxResultsPerTier ?? 6;
    const candidates: NonYouTubeAudioCandidate[] = [];
    let lastError: AppError | undefined;

    for (const provider of providers) {
      if (!provider.isConfigured()) {
        continue;
      }
      const res = await provider.search(query, maxPerTier);
      if (res.ok) {
        candidates.push(...res.value);
      } else {
        lastError = res.error;
      }
    }

    const prioritized = candidates
      .map((candidate, idx) => ({
        candidate,
        idx,
        score: classifyBackingTitle(candidate.title, candidate.artist).score,
      }))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((entry) => entry.candidate);

    const items = await Promise.all(
      prioritized.slice(0, maxPerTier).map(async (candidate, idx) => {
        const trackId = candidate.id;
        const lyricsDoc = await this.pairRemoteLyrics(candidate, trackId);
        const track: Track = {
          id: trackId,
          songCode: buildRemoteTrackSongCode(idx),
          sourceType: 'remote-audio',
          title: candidate.title,
          artist: candidate.artist,
          ...(candidate.album ? { album: candidate.album } : {}),
          durationMs: candidate.durationMs,
          ...(candidate.thumbnailUrl ? { thumbnailUrl: candidate.thumbnailUrl } : {}),
          remoteAudioUrl: candidate.audioUrl,
          remoteProvider: candidate.providerName,
          syncOffsetMs: 0,
          ...(lyricsDoc ? { lyricsId: lyricsDoc.id } : {}),
          isFavorite: false,
          createdAt: Date.now(),
        };
        return {
          tier: 2 as const,
          track,
          ...(lyricsDoc ? { lyricsDoc } : {}),
          customThemeReady: true,
        };
      }),
    );

    return { items, error: items.length === 0 ? lastError : undefined };
  }

  private async searchTier3YouTubeInstrumental(
    query: string,
    maxResults: number,
  ): Promise<{ items: UnifiedSearchResultItem[]; error?: AppError }> {
    const ytRes = await this.youtube.search(query, {
      suffixMode: 'instrumental',
      sourceType: 'youtube-pip',
      maxResults,
    });
    if (!ytRes.ok) {
      return { items: [], error: ytRes.error };
    }

    const items = await Promise.all(
      ytRes.value.items.map(async (track) => {
        const bestDoc = await this.pairYouTubeLyrics(track);
        const hasSynced = Boolean(bestDoc?.isSynced);
        const durationDeltaSec =
          bestDoc?.durationSec !== undefined && track.durationMs > 0
            ? Math.round(track.durationMs / 1000 - bestDoc.durationSec)
            : undefined;
        const recommendedSyncOffsetMs = hasSynced
          ? computeAutoDurationOffsetMs(track.durationMs, bestDoc?.durationSec)
          : 0;
        const effectiveOffset = track.syncOffsetMs !== 0 ? track.syncOffsetMs : recommendedSyncOffsetMs;

        return {
          tier: 3 as const,
          track: {
            ...track,
            sourceType: hasSynced ? ('youtube-pip' as const) : ('youtube-video' as const),
            syncOffsetMs: effectiveOffset,
            ...(bestDoc ? { lyricsId: bestDoc.id } : {}),
          },
          ...(bestDoc ? { lyricsDoc: bestDoc } : {}),
          customThemeReady: hasSynced,
          ...(durationDeltaSec !== undefined ? { durationDeltaSec } : {}),
          ...(recommendedSyncOffsetMs !== 0 ? { recommendedSyncOffsetMs } : {}),
        };
      }),
    );

    items.sort((a, b) => {
      if (a.customThemeReady !== b.customThemeReady) {
        return a.customThemeReady ? -1 : 1;
      }
      const absA = a.durationDeltaSec !== undefined ? Math.abs(a.durationDeltaSec) : Number.POSITIVE_INFINITY;
      const absB = b.durationDeltaSec !== undefined ? Math.abs(b.durationDeltaSec) : Number.POSITIVE_INFINITY;
      const exactA = absA <= 4;
      const exactB = absB <= 4;
      if (exactA !== exactB) {
        return exactA ? -1 : 1;
      }
      if (absA !== absB) {
        return absA - absB;
      }
      return 0;
    });

    return { items };
  }

  private async searchTier4YouTubeKaraoke(
    query: string,
    maxResults: number,
  ): Promise<{ items: UnifiedSearchResultItem[]; error?: AppError }> {
    const ytRes = await this.youtube.search(query, {
      suffixMode: 'karaoke',
      sourceType: 'youtube-video',
      maxResults,
    });
    if (!ytRes.ok) {
      return { items: [], error: ytRes.error };
    }

    return {
      items: ytRes.value.items.map((track) => ({
        tier: 4 as const,
        track: { ...track, sourceType: 'youtube-video' as const },
        customThemeReady: false,
      })),
    };
  }

  /**
   * Execute the 4-tier non-YouTube-first search waterfall:
   * Tier 1 (Host Songbook) -> Tier 2 (Self-Hosted Non-YouTube Audio + LRCLIB) ->
   * Tier 3 (YouTube Instrumental PiP + LRCLIB) -> Tier 4 (YouTube Burned-In Karaoke).
   */
  async search(query: string, options?: UnifiedSearchOptions): Promise<UnifiedSearchResponse> {
    const trimmed = query.trim();
    const maxResults = options?.maxResultsPerTier ?? 6;
    const includeTier3 = options?.includeTier3 ?? true;
    const includeTier4 = options?.includeTier4 ?? true;
    const tierErrors: Partial<Record<UnifiedSearchTier, AppError>> = {};

    const tier1 = await this.searchTier1Local(trimmed, options?.localTracks);

    if (!trimmed) {
      return {
        query: trimmed,
        tier1,
        tier2: [],
        tier3: [],
        tier4: [],
        all: [...tier1],
        tierErrors,
      };
    }

    const tier2Res = await this.searchTier2NonYouTube(trimmed, options);
    if (tier2Res.error) {
      tierErrors[2] = tier2Res.error;
    }

    const tier3Res = includeTier3
      ? await this.searchTier3YouTubeInstrumental(trimmed, maxResults)
      : { items: [] };
    if (tier3Res.error) {
      tierErrors[3] = tier3Res.error;
    }

    const tier4Res = includeTier4
      ? await this.searchTier4YouTubeKaraoke(trimmed, maxResults)
      : { items: [] };
    if (tier4Res.error) {
      tierErrors[4] = tier4Res.error;
    }

    const all = [...tier1, ...tier2Res.items, ...tier3Res.items, ...tier4Res.items];

    return {
      query: trimmed,
      tier1,
      tier2: tier2Res.items,
      tier3: tier3Res.items,
      tier4: tier4Res.items,
      all,
      tierErrors,
    };
  }
}

export const unifiedSearchService = new UnifiedSearchService();
