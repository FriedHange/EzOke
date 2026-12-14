import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components/toastStore';
import { playbackController } from '@/core/adapters/PlaybackController';
import { lyricsService } from '@/core/lyrics/LyricsService';
import { PlaybackCompletionTracker } from '@/core/player/completionTracker';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useThemeStore } from '@/core/theme/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

function makeYouTubeTrack(videoId: string, title: string, songCode = '90001'): Track {
  return {
    id: `yt:${videoId}`,
    songCode,
    sourceType: 'youtube-pip',
    youtubeVideoId: videoId,
    title,
    artist: 'Journey',
    durationMs: 180000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

function makeLyricsDoc(trackId: string, title: string): LyricsDocument {
  return {
    id: trackId,
    trackId,
    title,
    artist: 'Journey',
    isSynced: true,
    lines: [{ timeMs: 3000, text: 'Lying beside you' }],
    source: 'better-lyrics',
    updatedAt: 1000,
  };
}

function emitPlaybackEnded(): void {
  const listeners = (playbackController as unknown as { endedListeners: Set<() => void> })
    .endedListeners;
  for (const cb of listeners) {
    cb();
  }
}

describe('HITL Start-to-End Auto-Songbook Population', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await storageRepository.clearAllData();
    useToastStore.getState().clearToasts();
    usePlayerStore.getState().reset();
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });
    useLibraryStore.setState({ tracks: [], isHydrated: true });
    useThemeStore.setState({ introDelaySec: 0 });
  });

  afterEach(() => {
    usePlayerStore.getState().reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('PlaybackCompletionTracker', () => {
    it('verifies start-to-end playback even with mid-song pause/resume or minor rewind', () => {
      let clockMs = 1_000_000;
      const tracker = new PlaybackCompletionTracker({ nowFn: () => clockMs });

      tracker.onLoad('yt:song-1', 180_000);
      tracker.onPlay(0, 1);
      clockMs += 90_000;
      tracker.onPause();
      clockMs += 30_000; // Paused for 30s does not count as playback
      tracker.onPlay(90_000, 1);
      tracker.onSeek(90_000, 82_000); // Minor rewind
      clockMs += 92_000;

      expect(tracker.evaluateCompletion({ durationMs: 180_000 })).toBe(true);
    });

    it('rejects seek-to-end, large forward scrubs, mid-song starts, and stopped tracks', () => {
      let clockMs = 2_000_000;
      const tracker = new PlaybackCompletionTracker({ nowFn: () => clockMs });

      // Disqualify large forward scrub (>20% of duration)
      tracker.onLoad('yt:scrub', 180_000);
      tracker.onPlay(0, 1);
      clockMs += 20_000;
      tracker.onSeek(20_000, 120_000);
      clockMs += 60_000;
      expect(tracker.evaluateCompletion({ durationMs: 180_000 })).toBe(false);

      // Disqualify seeked-to-end
      tracker.onLoad('yt:seek-end', 180_000);
      tracker.onPlay(0, 1);
      clockMs += 170_000;
      expect(tracker.evaluateCompletion({ triggeredBySeek: true, durationMs: 180_000 })).toBe(false);

      // Disqualify starting midway
      tracker.onLoad('yt:mid-start', 180_000);
      tracker.onPlay(85_000, 1);
      clockMs += 95_000;
      expect(tracker.evaluateCompletion({ durationMs: 180_000 })).toBe(false);

      // Disqualify reset/stop
      tracker.onLoad('yt:stopped', 180_000);
      tracker.onPlay(0, 1);
      clockMs += 100_000;
      tracker.onReset();
      expect(tracker.evaluateCompletion({ durationMs: 180_000 })).toBe(false);
    });

    it('verifies restart followed by complete playback', () => {
      let clockMs = 3_000_000;
      const tracker = new PlaybackCompletionTracker({ nowFn: () => clockMs });

      tracker.onLoad('yt:restart', 120_000);
      tracker.onPlay(60_000, 1); // Initial bad start
      clockMs += 10_000;
      tracker.onRestart();
      tracker.onPlay(0, 1);
      clockMs += 120_000;

      expect(tracker.evaluateCompletion({ durationMs: 120_000 })).toBe(true);
    });
  });

  describe('playerStore + queueStore + libraryStore integration', () => {
    it('automatically saves verified completed track to Songbook with permanent songCode and lyrics', async () => {
      let fakeNow = 10_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

      const ytTrack = makeYouTubeTrack('complete-1', 'Open Arms', '90001');
      const lyrics = makeLyricsDoc(ytTrack.id, ytTrack.title);

      vi.spyOn(playbackController, 'load').mockResolvedValue();
      vi.spyOn(playbackController, 'play').mockResolvedValue();
      vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
      vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});
      vi.spyOn(playbackController, 'unload').mockImplementation(() => {});
      vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(180_000);
      vi.spyOn(playbackController, 'getCurrentTimeMs').mockReturnValue(0);
      vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
      vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: lyrics });

      await useQueueStore.getState().playNow(ytTrack, 'Carlo');
      await vi.waitFor(() => {
        expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:complete-1');
      });

      // Simulate full natural song playback from 0ms -> 180,000ms
      fakeNow += 180_000;
      emitPlaybackEnded();

      await vi.waitFor(() => {
        expect(useLibraryStore.getState().tracks).toHaveLength(1);
      });

      const savedTracks = useLibraryStore.getState().tracks;
      expect(savedTracks).toHaveLength(1);
      const saved = savedTracks[0]!;
      expect(saved.id).toBe('yt:complete-1');
      expect(saved.songCode).toBe('10001');
      expect(saved.verifiedAt).toBe(fakeNow);
      expect(saved.lyricsId).toBe('yt:complete-1');

      const stored = await storageRepository.getTrack('yt:complete-1');
      expect(stored?.songCode).toBe('10001');
      expect(stored?.verifiedAt).toBe(fakeNow);
      const storedLyrics = await storageRepository.getLyricsByTrackId('yt:complete-1');
      expect(storedLyrics?.lines[0]?.text).toBe('Lying beside you');

      const toast = useToastStore.getState().toasts.find((t) =>
        t.title.includes('Added to Songbook as #10001'),
      );
      expect(toast).toBeDefined();
    });

    it('does NOT add track when stopped or skipped midway or seeked directly to end', async () => {
      let fakeNow = 20_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

      vi.spyOn(playbackController, 'load').mockResolvedValue();
      vi.spyOn(playbackController, 'play').mockResolvedValue();
      vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
      vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});
      vi.spyOn(playbackController, 'unload').mockImplementation(() => {});
      vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(180_000);
      vi.spyOn(playbackController, 'getCurrentTimeMs').mockReturnValue(0);
      vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
      vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

      // 1) Stopped midway
      const tStopped = makeYouTubeTrack('stopped-mid', 'Stopped Midway');
      await useQueueStore.getState().playNow(tStopped);
      fakeNow += 45_000;
      useQueueStore.getState().stopCurrent();
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(useLibraryStore.getState().tracks).toHaveLength(0);

      // 2) Skipped midway to another queued song
      const tSkipped = makeYouTubeTrack('skipped-mid', 'Skipped Midway');
      const tNext = makeYouTubeTrack('seeked-end', 'Seeked To End');
      await useQueueStore.getState().playNow(tSkipped);
      useQueueStore.getState().enqueue(tNext);
      fakeNow += 50_000;
      await useQueueStore.getState().advanceNext();
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(useLibraryStore.getState().tracks).toHaveLength(0);

      // 3) Seeked directly to end on the active track
      fakeNow += 180_000;
      usePlayerStore.getState().seekTo(180_000);
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(useLibraryStore.getState().tracks).toHaveLength(0);
    });

    it('marks already-saved songbook track verifiedAt without duplicating entries', async () => {
      let fakeNow = 30_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

      const existing: Track = {
        ...makeYouTubeTrack('saved-1', 'Faithfully', '10005'),
        createdAt: fakeNow,
      };
      await storageRepository.saveTrack(existing);
      await useLibraryStore.getState().hydrate({ seedStarterIfEmpty: false });
      expect(useLibraryStore.getState().tracks).toHaveLength(1);
      expect(useLibraryStore.getState().tracks[0]?.verifiedAt).toBeUndefined();

      vi.spyOn(playbackController, 'load').mockResolvedValue();
      vi.spyOn(playbackController, 'play').mockResolvedValue();
      vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
      vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});
      vi.spyOn(playbackController, 'unload').mockImplementation(() => {});
      vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(180_000);
      vi.spyOn(playbackController, 'getCurrentTimeMs').mockReturnValue(0);
      vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
      vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

      await useQueueStore.getState().playNow(existing);
      fakeNow += 180_000;
      emitPlaybackEnded();

      await new Promise((resolve) => setTimeout(resolve, 40));

      const tracks = useLibraryStore.getState().tracks;
      expect(tracks).toHaveLength(1);
      expect(tracks[0]?.songCode).toBe('10005');
      expect(tracks[0]?.verifiedAt).toBe(fakeNow);
    });
  });
});
