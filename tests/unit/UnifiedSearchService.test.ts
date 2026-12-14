import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SelfHostedCatalogProvider } from '@/core/audio/SelfHostedCatalogProvider';
import type { LyricsService } from '@/core/lyrics/LyricsService';
import { UnifiedSearchService } from '@/core/search/UnifiedSearchService';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useThemeStore } from '@/core/theme/themeStore';
import type { YouTubeSearchService } from '@/core/youtube/YouTubeSearchService';
import { useLibraryStore } from '@/store/libraryStore';
import { useQueueStore } from '@/store/queueStore';
import { ok } from '@/types/result';
import type { Track } from '@/types/track';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildMinimalKarFileBytes(title: string, lyricText: string): Uint8Array {
  // MThd header: format 0, 1 track, 480 ppq
  const header = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x01, 0xe0,
  ];
  const encoder = new TextEncoder();
  const titleBytes = encoder.encode(`@T${title}`);
  const lyricBytes = encoder.encode(lyricText);

  const trackEvents = [
    0x00,
    0xff,
    0x05,
    titleBytes.length,
    ...titleBytes,
    0x60,
    0xff,
    0x05,
    lyricBytes.length,
    ...lyricBytes,
    0x60,
    0x90,
    0x3c,
    0x64,
    0x60,
    0x80,
    0x3c,
    0x00,
    0x00,
    0xff,
    0x2f,
    0x00,
  ];

  const len = trackEvents.length;
  const trackHeader = [
    0x4d,
    0x54,
    0x72,
    0x6b,
    (len >>> 24) & 0xff,
    (len >>> 16) & 0xff,
    (len >>> 8) & 0xff,
    len & 0xff,
  ];

  return new Uint8Array([...header, ...trackHeader, ...trackEvents]);
}

describe('UnifiedSearchService & Non-YouTube Providers', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await storageRepository.clearAllData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('executes strict Tier 1 -> Tier 2 -> Tier 3 -> Tier 4 priority ordering', async () => {
    const localTrack: Track = {
      id: 'local-10001',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Tala',
      artist: 'Sarah Geronimo',
      durationMs: 215000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };

    const selfHosted = new SelfHostedCatalogProvider({
      catalogUrl: 'https://nas.local/catalog.json',
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse({
          tracks: [
            {
              id: 'sh-1',
              title: 'Tala (Minus One)',
              artist: 'OPM Backing',
              durationMs: 214000,
              audioUrl: 'https://nas.local/tala-minus-one.mp3',
              rawLrc: '[00:05.00] Tala sa gabi',
            },
          ],
        }),
      ),
    });

    const mockLyrics = {
      searchCandidates: vi.fn().mockResolvedValue(
        ok([
          {
            id: 'lrc-1',
            title: 'Tala',
            artist: 'Sarah Geronimo',
            isSynced: true,
            source: 'lrclib',
            document: {
              id: 'lrc-1',
              title: 'Tala',
              artist: 'Sarah Geronimo',
              isSynced: true,
              lines: [{ timeMs: 4000, text: 'Synced from LRCLIB' }],
              source: 'lrclib',
              updatedAt: Date.now(),
            },
          },
        ]),
      ),
    } as unknown as LyricsService;

    const mockYouTube = {
      search: vi.fn().mockImplementation(async (_q: string, opts?: { suffixMode?: string }) => {
        if (opts?.suffixMode === 'instrumental') {
          return ok({
            fromCache: false,
            queryUsed: 'Tala instrumental',
            items: [
              {
                id: 'yt:instr-1',
                songCode: '90001',
                sourceType: 'youtube-pip',
                youtubeVideoId: 'instr-1',
                title: 'Tala Instrumental',
                artist: 'OPM Minus One',
                durationMs: 215000,
                syncOffsetMs: 0,
                isFavorite: false,
                createdAt: Date.now(),
              },
            ],
          });
        }
        return ok({
          fromCache: false,
          queryUsed: 'Tala karaoke',
          items: [
            {
              id: 'yt:kar-1',
              songCode: '90002',
              sourceType: 'youtube-video',
              youtubeVideoId: 'kar-1',
              title: 'Tala Karaoke Version',
              artist: 'Karaoke Channel',
              durationMs: 216000,
              syncOffsetMs: 0,
              isFavorite: false,
              createdAt: Date.now(),
            },
          ],
        });
      }),
    } as unknown as YouTubeSearchService;

    const unified = new UnifiedSearchService({
      storage: storageRepository,
      lyrics: mockLyrics,
      youtube: mockYouTube,
      nonYouTubeProviders: [selfHosted],
    });

    const result = await unified.search('Tala', { localTracks: [localTrack] });

    expect(result.tier1).toHaveLength(1);
    expect(result.tier2).toHaveLength(1);
    expect(result.tier3).toHaveLength(1);
    expect(result.tier4).toHaveLength(1);

    expect(result.all.map((item) => item.tier)).toEqual([1, 2, 3, 4]);
    expect(result.all[0].customThemeReady).toBe(true);
    expect(result.all[1].track.sourceType).toBe('remote-audio');
    expect(result.all[1].customThemeReady).toBe(true);
    expect(result.all[1].lyricsDoc?.lines[0].text).toBe('Tala sa gabi');
    expect(result.all[2].track.sourceType).toBe('youtube-pip');
    expect(result.all[2].customThemeReady).toBe(true);
    expect(result.all[2].lyricsDoc?.lines[0].text).toBe('Synced from LRCLIB');
    expect(result.all[3].track.sourceType).toBe('youtube-video');
    expect(result.all[3].customThemeReady).toBe(false);
  });

  it('runs with zero default non-YouTube providers and marks unsynced YT hits as youtube-video', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const mockLyrics = {
      searchCandidates: vi.fn().mockResolvedValue(ok([])),
    } as unknown as LyricsService;
    const mockYouTube = {
      search: vi.fn().mockResolvedValue(
        ok({
          fromCache: false,
          queryUsed: 'Rare Song instrumental',
          items: [
            {
              id: 'yt:rare-1',
              songCode: '90001',
              sourceType: 'youtube-pip',
              youtubeVideoId: 'rare-1',
              title: 'Rare Song - Indie Artist (Karaoke Version)',
              artist: 'Random Channel',
              durationMs: 180000,
              syncOffsetMs: 0,
              isFavorite: false,
              createdAt: Date.now(),
            },
          ],
        }),
      ),
    } as unknown as YouTubeSearchService;

    const unified = new UnifiedSearchService({
      storage: storageRepository,
      lyrics: mockLyrics,
      youtube: mockYouTube,
    });

    const result = await unified.search('Rare Song', { includeTier4: false });
    expect(result.tier2).toHaveLength(0);
    expect(result.tier3).toHaveLength(1);
    expect(result.tier3[0].track.sourceType).toBe('youtube-video');
    expect(result.tier3[0].customThemeReady).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('includes track.artist + track.title candidate queries for pre-split YouTube tracks', async () => {
    const searchCandidatesSpy = vi.fn().mockImplementation(async (query: string) => {
      if (query === 'Open Arms Journey') {
        return ok([
          {
            id: 'lrclib-1',
            title: 'Open Arms',
            artist: 'Journey',
            isSynced: true,
            source: 'lrclib' as const,
            document: {
              id: 'lrclib-1',
              title: 'Open Arms',
              artist: 'Journey',
              isSynced: true,
              lines: [{ timeMs: 3000, text: 'Lying beside you' }],
              source: 'lrclib' as const,
              updatedAt: Date.now(),
            },
          },
        ]);
      }
      return ok([]);
    });

    const mockLyrics = {
      searchCandidates: searchCandidatesSpy,
    } as unknown as LyricsService;

    const mockYouTube = {
      search: vi.fn().mockResolvedValue(
        ok({
          fromCache: false,
          queryUsed: 'Open Arms instrumental',
          items: [
            {
              id: 'yt:open-arms-1',
              songCode: '90001',
              sourceType: 'youtube-pip',
              youtubeVideoId: 'open-arms-1',
              title: 'Journey',
              artist: 'Open Arms',
              durationMs: 210000,
              syncOffsetMs: 0,
              isFavorite: false,
              createdAt: Date.now(),
            },
          ],
        }),
      ),
    } as unknown as YouTubeSearchService;

    const unified = new UnifiedSearchService({
      storage: storageRepository,
      lyrics: mockLyrics,
      youtube: mockYouTube,
    });

    const result = await unified.search('Open Arms', { includeTier4: false });
    expect(searchCandidatesSpy).toHaveBeenCalledWith('Open Arms Journey', 210);
    expect(result.tier3[0].track.sourceType).toBe('youtube-pip');
    expect(result.tier3[0].customThemeReady).toBe(true);
    expect(result.tier3[0].lyricsDoc?.lines[0].text).toBe('Lying beside you');
  });

  it('ranks same-duration matches first in Tier 3 and attaches auto-delay syncOffsetMs when durations differ', async () => {
    const searchCandidatesSpy = vi.fn().mockResolvedValue(
      ok([
        {
          id: 'lrclib-dur',
          title: 'Open Arms',
          artist: 'Journey',
          durationSec: 200,
          isSynced: true,
          source: 'lrclib' as const,
          document: {
            id: 'lrclib-dur',
            title: 'Open Arms',
            artist: 'Journey',
            durationSec: 200,
            isSynced: true,
            lines: [{ timeMs: 3000, text: 'Lying beside you' }],
            source: 'lrclib' as const,
            updatedAt: Date.now(),
          },
        },
      ]),
    );

    const mockLyrics = { searchCandidates: searchCandidatesSpy } as unknown as LyricsService;
    const mockYouTube = {
      search: vi.fn().mockResolvedValue(
        ok({
          fromCache: false,
          queryUsed: 'Open Arms instrumental',
          items: [
            {
              id: 'yt:longer',
              songCode: '90001',
              sourceType: 'youtube-pip' as const,
              youtubeVideoId: 'longer00001',
              title: 'Open Arms - Journey',
              artist: 'Channel',
              durationMs: 206000, // +6s longer intro
              syncOffsetMs: 0,
              isFavorite: false,
              createdAt: Date.now(),
            },
            {
              id: 'yt:exact',
              songCode: '90002',
              sourceType: 'youtube-pip' as const,
              youtubeVideoId: 'exact000001',
              title: 'Open Arms - Journey',
              artist: 'Channel',
              durationMs: 200000, // Exact 200s match
              syncOffsetMs: 0,
              isFavorite: false,
              createdAt: Date.now(),
            },
          ],
        }),
      ),
    } as unknown as YouTubeSearchService;

    const unified = new UnifiedSearchService({
      storage: storageRepository,
      lyrics: mockLyrics,
      youtube: mockYouTube,
    });

    const result = await unified.search('Open Arms', { includeTier4: false });
    expect(result.tier3).toHaveLength(2);
    expect(result.tier3[0]!.track.id).toBe('yt:exact');
    expect(result.tier3[0]!.durationDeltaSec).toBe(0);
    expect(result.tier3[1]!.track.id).toBe('yt:longer');
    expect(result.tier3[1]!.recommendedSyncOffsetMs).toBe(-6000);
    expect(result.tier3[1]!.track.syncOffsetMs).toBe(-6000);
  });
});

describe('V2/V3/V6 themeStore, libraryStore songCodes & stems, and queueStore limits', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await storageRepository.clearAllData();
    useThemeStore.getState().resetTheme();
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });
    useLibraryStore.setState({
      tracks: [],
      isHydrated: false,
      isImporting: false,
      importProgress: { completed: 0, total: 0, currentFile: null },
      searchQuery: '',
      filter: 'all',
      errorMessage: null,
      importErrors: [],
    });
  });

  it('cycles theme presets and saves/deletes custom stage backgrounds in themeStore', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:bg-preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const firstPreset = useThemeStore.getState().backgroundPreset;
    const nextPreset = useThemeStore.getState().cycleBackgroundPreset();
    expect(nextPreset).not.toBe(firstPreset);

    const bgFile = new File(['img-bytes'], 'sunset.jpg', { type: 'image/jpeg' });
    const savedMeta = await useThemeStore.getState().saveCustomBackground(bgFile);
    expect(useThemeStore.getState().backgroundPreset).toBe('custom-media');
    expect(useThemeStore.getState().customBackgroundId).toBe(savedMeta.id);
    expect(useThemeStore.getState().customBackgroundUrl).toBe('blob:bg-preview');

    await useThemeStore.getState().deleteCustomBackground(savedMeta.id);
    expect(useThemeStore.getState().backgroundPreset).toBe('tropical-beach');
    expect(useThemeStore.getState().customBackgroundUrl).toBeNull();
  });

  it('assigns 5-digit songCodes, imports .kar MIDI lyrics, and pairs *_vocals guide stems', async () => {
    const karBytes = buildMinimalKarFileBytes('Lupang Hinirang', 'Bayang magiliw');
    const karFile = new File([karBytes.buffer as ArrayBuffer], 'Lupang Hinirang.kar', {
      type: 'audio/midi',
    });
    Object.defineProperty(karFile, 'arrayBuffer', {
      value: async () => karBytes.buffer.slice(0),
      configurable: true,
    });

    const instrFile = new File(['instr'], 'My Way (instrumental).mp3', { type: 'audio/mpeg' });
    const vocalFile = new File(['vocals'], 'My Way (vocals).mp3', { type: 'audio/mpeg' });

    const res = await useLibraryStore.getState().importFiles([karFile, instrFile, vocalFile]);
    expect(res.importedTracks).toHaveLength(2);
    expect(res.importedTracks.map((t) => t.songCode)).toEqual(['10001', '10002']);

    const karTrack = useLibraryStore.getState().findTrackBySongCode('10001');
    expect(karTrack?.sourceType).toBe('local-midi-kar');
    const karLyrics = karTrack
      ? await storageRepository.getLyricsByTrackId(karTrack.id)
      : undefined;
    expect(karLyrics?.isSynced).toBe(true);

    const dualStemTrack = useLibraryStore.getState().findTrackBySongCode('10002');
    expect(dualStemTrack?.guideVocalBlobKey).toBe(`${dualStemTrack?.id}:guide-vocal`);
    const vocalBlob = dualStemTrack
      ? await storageRepository.getGuideVocalBlob(dualStemTrack.id)
      : null;
    expect(vocalBlob).not.toBeNull();
    expect(useLibraryStore.getState().getCatalogSummary()).toHaveLength(2);
  });

  it('enforces per-guest queue limits and duplicate protection in enqueueWithLimit', () => {
    const makeTrack = (id: string, songCode: string): Track => ({
      id,
      songCode,
      sourceType: 'local-audio',
      title: `Song ${songCode}`,
      artist: 'OPM',
      durationMs: 180000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    });

    const r1 = useQueueStore.getState().enqueueWithLimit(makeTrack('t1', '10001'), {
      addedBy: 'Carlo',
      addedByClientId: 'guest-1',
      maxSongsPerGuest: 2,
    });
    expect(r1.ok).toBe(true);

    // Duplicate track rejected
    const dup = useQueueStore.getState().enqueueWithLimit(makeTrack('t1', '10001'), {
      addedBy: 'Mika',
      addedByClientId: 'guest-2',
      maxSongsPerGuest: 2,
    });
    expect(dup.ok).toBe(false);

    const r2 = useQueueStore.getState().enqueueWithLimit(makeTrack('t2', '10002'), {
      addedBy: 'Carlo',
      addedByClientId: 'guest-1',
      maxSongsPerGuest: 2,
    });
    expect(r2.ok).toBe(true);

    // 3rd song by same guest rejected (max 2)
    const r3 = useQueueStore.getState().enqueueWithLimit(makeTrack('t3', '10003'), {
      addedBy: 'Carlo',
      addedByClientId: 'guest-1',
      maxSongsPerGuest: 2,
    });
    expect(r3.ok).toBe(false);
    expect(useQueueStore.getState().countByClientId('guest-1')).toBe(2);
  });
});
