import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components/toastStore';
import { playbackController } from '@/core/adapters/PlaybackController';
import { lyricsService } from '@/core/lyrics/LyricsService';
import { storageRepository } from '@/core/storage/StorageRepository';
import { usePlayerStore } from '@/store/playerStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

function makeYouTubeTrack(id = 'yt:openarms'): Track {
  return {
    id,
    songCode: '90001',
    sourceType: 'youtube-pip',
    youtubeVideoId: id.replace('yt:', ''),
    title: 'Open Arms',
    artist: 'Journey',
    durationMs: 210000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

describe('playerStore YouTube display mode auto-switch', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await storageRepository.clearAllData();
    useToastStore.getState().clearToasts();
    usePlayerStore.getState().reset();

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(210000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
  });

  afterEach(() => {
    usePlayerStore.getState().reset();
    vi.restoreAllMocks();
  });

  it('stays in pip mode when synced LRCLIB lyrics resolve for a YouTube track', async () => {
    const syncedDoc: LyricsDocument = {
      id: 'yt:openarms',
      trackId: 'yt:openarms',
      title: 'Open Arms',
      artist: 'Journey',
      isSynced: true,
      lines: [{ timeMs: 3000, text: 'Lying beside you' }],
      source: 'lrclib',
      updatedAt: Date.now(),
    };
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: syncedDoc });

    await usePlayerStore.getState().loadTrack(makeYouTubeTrack());
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('pip');
    expect(usePlayerStore.getState().lyricsDoc?.isSynced).toBe(true);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('switches automatically to fullscreen video and emits info toast when no synced lyrics exist', async () => {
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

    await usePlayerStore.getState().loadTrack(makeYouTubeTrack('yt:nolrc'));
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('fullscreen');
    const toast = useToastStore.getState().toasts.at(-1);
    expect(toast?.title).toBe('No synced lyrics found — showing YouTube video');

    // Manual toggle switches between fullscreen and pip
    usePlayerStore.getState().toggleYouTubeDisplayMode();
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('pip');

    usePlayerStore.getState().toggleYouTubeDisplayMode();
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('fullscreen');

    // Applying synced lyrics manually switches back to pip
    await usePlayerStore.getState().applyLyrics({
      id: 'yt:nolrc',
      trackId: 'yt:nolrc',
      title: 'Manual',
      artist: 'Artist',
      isSynced: true,
      lines: [{ timeMs: 1000, text: 'Now synced' }],
      source: 'manual',
      updatedAt: Date.now(),
    });
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('pip');
  });

  it('applies lyrics without plain text without changing fullscreen video mode', async () => {
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

    await usePlayerStore.getState().loadTrack(makeYouTubeTrack('yt:emptylyrics'));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('fullscreen');

    const applied = await usePlayerStore.getState().applyLyrics({
      id: 'yt:emptylyrics',
      title: 'No lyrics',
      artist: 'Artist',
      isSynced: false,
      lines: [],
      source: 'manual',
      updatedAt: Date.now(),
    });

    expect(applied.ok).toBe(true);
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('fullscreen');
  });
});
