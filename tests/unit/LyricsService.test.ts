import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { LrclibProvider, type LrclibApiRecord } from '@/core/lyrics/LrclibProvider';
import { lyricsService, LyricsService } from '@/core/lyrics/LyricsService';
import { ProxyLyricsProvider } from '@/core/lyrics/ProxyLyricsProvider';
import { storageRepository } from '@/core/storage/StorageRepository';
import { usePlayerStore } from '@/store/playerStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeTrack(overrides?: Partial<Track>): Track {
  return {
    id: 'track-p3-1',
    songCode: '10001',
    sourceType: 'local-audio',
    title: 'Midnight Stage',
    artist: 'Neon Band',
    durationMs: 200000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('LyricsService', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    });
    await storageRepository.clearAllData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns IndexedDB cached lyrics first without calling network providers', async () => {
    const track = makeTrack();
    const cachedDoc: LyricsDocument = {
      id: track.id,
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      isSynced: true,
      lines: [{ timeMs: 1000, text: 'Cached line' }],
      source: 'lrclib',
      updatedAt: Date.now(),
    };
    await storageRepository.saveTrack(track);
    await storageRepository.saveLyrics(cachedDoc);

    const fetchMock = vi.fn<typeof fetch>();
    const service = new LyricsService({
      storage: storageRepository,
      lrclib: new LrclibProvider({ fetchFn: fetchMock }),
      proxy: new ProxyLyricsProvider({ baseUrl: '', fetchFn: fetchMock }),
    });

    const result = await service.resolveLyrics(track);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value?.lines[0].text).toBe('Cached line');
    }
  });

  it('falls back from 404 exact match to fuzzy search and caches result in IndexedDB', async () => {
    const track = makeTrack();
    await storageRepository.saveTrack(track);

    const searchRecord: LrclibApiRecord = {
      id: 77,
      trackName: 'Midnight Stage',
      artistName: 'Neon Band',
      duration: 201,
      syncedLyrics: '[00:08.00] From fuzzy search',
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('/get?')) {
        return jsonResponse({ message: 'Not found' }, 404);
      }
      return jsonResponse([searchRecord]);
    });

    const service = new LyricsService({
      storage: storageRepository,
      lrclib: new LrclibProvider({ fetchFn: fetchMock }),
      proxy: new ProxyLyricsProvider({ baseUrl: '', fetchFn: fetchMock }),
    });

    const result = await service.resolveLyrics(track);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value?.trackId).toBe(track.id);
      expect(result.value?.lines[0].text).toBe('From fuzzy search');
    }

    // Verify cached in IndexedDB for subsequent offline playback
    const cached = await storageRepository.getLyricsByTrackId(track.id);
    expect(cached?.lines[0].text).toBe('From fuzzy search');
    const savedTrack = await storageRepository.getTrack(track.id);
    expect(savedTrack?.lyricsId).toBe(track.id);
  });

  it('uses optional ProxyLyricsProvider only when configured and LRCLIB returns no matches', async () => {
    const track = makeTrack();
    await storageRepository.saveTrack(track);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://lrclib.net')) {
        if (url.includes('/get?')) {
          return jsonResponse({}, 404);
        }
        return jsonResponse([]);
      }
      return jsonResponse({
        title: 'Midnight Stage',
        artist: 'Neon Band',
        plainLyrics: 'Proxy fallback verse one',
      });
    });

    const service = new LyricsService({
      storage: storageRepository,
      lrclib: new LrclibProvider({ fetchFn: fetchMock }),
      proxy: new ProxyLyricsProvider({
        baseUrl: 'https://lyrics-proxy.example.com',
        fetchFn: fetchMock,
      }),
    });

    const result = await service.resolveLyrics(track);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value?.source).toBe('proxy');
      expect(result.value?.plainText).toBe('Proxy fallback verse one');
    }
  });

  it('parses noisy YouTube karaoke titles and resolves title/artist without channel name', async () => {
    const ytTrack = makeTrack({
      id: 'yt:openarms123',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'openarms123',
      title: 'Open Arms - Journey (Karaoke Version)',
      artist: 'Sing King',
    });

    const getExactMock = vi
      .fn()
      .mockImplementation(async (query: { artist: string; title: string }) => {
        if (query.artist === 'Journey' && query.title === 'Open Arms') {
          return {
            ok: true as const,
            value: {
              id: 'lrclib-journey',
              title: 'Open Arms',
              artist: 'Journey',
              isSynced: true,
              lines: [{ timeMs: 3000, text: 'Lying beside you' }],
              source: 'lrclib' as const,
              updatedAt: Date.now(),
            },
          };
        }
        return { ok: true as const, value: null };
      });

    const mockLrclib = {
      getExact: getExactMock,
      search: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    } as unknown as LrclibProvider;

    const service = new LyricsService({
      storage: storageRepository,
      lrclib: mockLrclib,
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const res = await service.resolveLyrics(ytTrack);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value?.lines[0].text).toBe('Lying beside you');
      expect(res.value?.artist).toBe('Journey');
    }

    expect(getExactMock).toHaveBeenCalledTimes(1);
    expect(getExactMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Open Arms', artist: 'Journey' }),
    );
    for (const call of getExactMock.mock.calls) {
      expect(call[0].artist).not.toBe('Sing King');
    }
  });

  it('falls back to swapped artist/title when YouTube video uses Artist - Title order', async () => {
    const ytTrack = makeTrack({
      id: 'yt:openarms-swapped',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'openarms456',
      title: 'Journey - Open Arms (Karaoke Version)',
      artist: 'Sing King',
    });

    const getExactMock = vi
      .fn()
      .mockImplementation(async (query: { artist: string; title: string }) => {
        if (query.artist === 'Journey' && query.title === 'Open Arms') {
          return {
            ok: true as const,
            value: {
              id: 'lrclib-journey-swapped',
              title: 'Open Arms',
              artist: 'Journey',
              isSynced: true,
              lines: [{ timeMs: 3000, text: 'Lying beside you' }],
              source: 'lrclib' as const,
              updatedAt: Date.now(),
            },
          };
        }
        return { ok: true as const, value: null };
      });

    const mockLrclib = {
      getExact: getExactMock,
      search: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    } as unknown as LrclibProvider;

    const service = new LyricsService({
      storage: storageRepository,
      lrclib: mockLrclib,
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const res = await service.resolveLyrics(ytTrack);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value?.artist).toBe('Journey');
    }
    expect(getExactMock).toHaveBeenCalledTimes(2);
  });

  it('resolves pre-split YouTube tracks (title="Journey", artist="Open Arms") via swapped exact match', async () => {
    const preSplitTrack = makeTrack({
      id: 'yt:presplit-1',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'presplit-1',
      title: 'Journey',
      artist: 'Open Arms',
    });

    const getExactMock = vi
      .fn()
      .mockImplementation(async (query: { artist: string; title: string }) => {
        if (query.artist === 'Journey' && query.title === 'Open Arms') {
          return {
            ok: true as const,
            value: {
              id: 'lrclib-journey-2',
              title: 'Open Arms',
              artist: 'Journey',
              isSynced: true,
              lines: [{ timeMs: 3000, text: 'Matched pre-split' }],
              source: 'lrclib' as const,
              updatedAt: Date.now(),
            },
          };
        }
        return { ok: true as const, value: null };
      });

    const mockLrclib = {
      getExact: getExactMock,
      search: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    } as unknown as LrclibProvider;

    const service = new LyricsService({
      storage: storageRepository,
      lrclib: mockLrclib,
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const res = await service.resolveLyrics(preSplitTrack);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value?.lines[0].text).toBe('Matched pre-split');
    }
  });
});

describe('playerStore Phase 3 lyrics integration', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await storageRepository.clearAllData();
    usePlayerStore.getState().reset();
  });

  it('ignores stale async lyrics response when user switches tracks rapidly', async () => {
    const trackA = makeTrack({ id: 'track-a', title: 'Song A' });
    const trackB = makeTrack({ id: 'track-b', title: 'Song B' });

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(180000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(true);

    let resolveTrackALyrics: (val: { ok: true; value: LyricsDocument }) => void = () => {};

    vi.spyOn(lyricsService, 'resolveLyrics').mockImplementation((track) => {
      if (track.id === 'track-a') {
        return new Promise((resolve) => {
          resolveTrackALyrics = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        value: {
          id: track.id,
          trackId: track.id,
          title: 'Song B',
          artist: 'Neon Band',
          isSynced: true,
          lines: [{ timeMs: 2000, text: 'Track B lyrics' }],
          source: 'lrclib',
          updatedAt: Date.now(),
        },
      });
    });

    await usePlayerStore.getState().loadTrack(trackA);
    await usePlayerStore.getState().loadTrack(trackB);

    // Track A resolves AFTER Track B is already active -> must be ignored
    resolveTrackALyrics({
      ok: true,
      value: {
        id: 'track-a',
        trackId: 'track-a',
        title: 'Song A',
        artist: 'Neon Band',
        isSynced: true,
        lines: [{ timeMs: 1000, text: 'Stale Track A lyrics' }],
        source: 'lrclib',
        updatedAt: Date.now(),
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(usePlayerStore.getState().activeTrack?.id).toBe('track-b');
    expect(usePlayerStore.getState().lyricsDoc?.lines[0].text).toBe('Track B lyrics');
  });

  it('applies manual lyrics to active track and exports valid .lrc filename/content', async () => {
    const track = makeTrack();
    await storageRepository.saveTrack(track);

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(200000);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

    await usePlayerStore.getState().loadTrack(track);

    const manualDoc: LyricsDocument = {
      id: 'temp',
      title: 'Midnight Stage',
      artist: 'Neon Band',
      isSynced: true,
      lines: [{ timeMs: 12340, text: 'Manually synced line' }],
      source: 'manual',
      updatedAt: Date.now(),
    };

    const applied = await usePlayerStore.getState().applyLyrics(manualDoc);
    expect(applied.ok).toBe(true);
    expect(usePlayerStore.getState().lyricsDoc?.lines[0].text).toBe('Manually synced line');

    const exported = usePlayerStore.getState().exportCurrentLrc();
    expect(exported).not.toBeNull();
    expect(exported?.filename).toBe('Neon Band - Midnight Stage.lrc');
    expect(exported?.content).toContain('[00:12.34] Manually synced line');
  });
});
