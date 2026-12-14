import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { lyricsService } from '@/core/lyrics/LyricsService';
import { storageRepository } from '@/core/storage/StorageRepository';
import { SCENIC_BACKGROUND_PRESETS, useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { Track } from '@/types/track';

function makeTrack(id = 'track-intro-1', title = 'Harana'): Track {
  return {
    id,
    songCode: '10001',
    sourceType: 'local-audio',
    title,
    artist: 'Parokya ni Edgar',
    durationMs: 210000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

describe('themeStore multi-source backgrounds, lyric transitions & introDelaySec', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await storageRepository.clearAllData();
    useThemeStore.getState().resetTheme();
  });

  it('validates YouTube URLs and remote image/video URLs and clamps introDelaySec', () => {
    const store = useThemeStore.getState();
    expect(store.introDelaySec).toBe(3);
    expect(store.lyricTransition).toBe('slide-up');

    const badYt = store.setYouTubeBackground('not-a-valid-video');
    expect(badYt.ok).toBe(false);

    const goodYt = store.setYouTubeBackground('https://youtu.be/dQw4w9WgXcQ');
    expect(goodYt.ok).toBe(true);
    expect(useThemeStore.getState().backgroundPreset).toBe('youtube-bg');
    expect(useThemeStore.getState().youtubeBackgroundVideoId).toBe('dQw4w9WgXcQ');

    const badRemote = useThemeStore.getState().setRemoteBackground('javascript:alert(1)');
    expect(badRemote.ok).toBe(false);

    const videoRemote = useThemeStore
      .getState()
      .setRemoteBackground('https://cdn.example.com/loop.mp4?v=1');
    expect(videoRemote.ok).toBe(true);
    expect(useThemeStore.getState().backgroundPreset).toBe('remote-url');
    expect(useThemeStore.getState().remoteBackgroundKind).toBe('video');

    const imgRemote = useThemeStore
      .getState()
      .setRemoteBackground('https://cdn.example.com/stage.jpg');
    expect(imgRemote.ok).toBe(true);
    expect(useThemeStore.getState().remoteBackgroundKind).toBe('image');

    useThemeStore.getState().setIntroDelaySec(15);
    expect(useThemeStore.getState().introDelaySec).toBe(10);
    useThemeStore.getState().setIntroDelaySec(-2);
    expect(useThemeStore.getState().introDelaySec).toBe(0);

    useThemeStore.getState().setLyricTransition('karaoke-flip');
    expect(useThemeStore.getState().lyricTransition).toBe('karaoke-flip');
  });

  it('cycles through all 12 scenic background presets', () => {
    const seen = new Set<string>();
    for (let i = 0; i < SCENIC_BACKGROUND_PRESETS.length; i += 1) {
      seen.add(useThemeStore.getState().cycleBackgroundPreset());
    }
    expect(seen.size).toBe(12);
  });
});

describe('playerStore Song Start Title Intro Delay (introCountdown)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await storageRepository.clearAllData();
    useThemeStore.getState().resetTheme();
    usePlayerStore.getState().reset();
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'play').mockResolvedValue();
    vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(210000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(true);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
  });

  afterEach(() => {
    usePlayerStore.getState().reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('counts down introDelaySec before starting playback and forwards singer from queueStore', async () => {
    useThemeStore.getState().setIntroDelaySec(3);
    const playSpy = vi.spyOn(playbackController, 'play');

    await useQueueStore.getState().playNow(makeTrack(), 'Carlo');

    expect(playSpy).not.toHaveBeenCalled();
    expect(usePlayerStore.getState().status).toBe('paused');
    expect(usePlayerStore.getState().introCountdown).toEqual(
      expect.objectContaining({
        singer: 'Carlo',
        totalSec: 3,
        remainingSec: 3,
      }),
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(usePlayerStore.getState().introCountdown?.remainingSec).toBe(2);
    expect(playSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(usePlayerStore.getState().introCountdown?.remainingSec).toBe(1);
    expect(playSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(usePlayerStore.getState().introCountdown).toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().status).toBe('playing');
  });

  it('skipIntroDelay starts playback immediately and pause/reset cancel countdown cleanly', async () => {
    useThemeStore.getState().setIntroDelaySec(4);
    const playSpy = vi.spyOn(playbackController, 'play');

    await usePlayerStore.getState().loadTrack(makeTrack('t-skip'), {
      autoPlay: true,
      singer: 'Mika',
    });
    expect(usePlayerStore.getState().introCountdown?.remainingSec).toBe(4);

    await usePlayerStore.getState().skipIntroDelay();
    expect(usePlayerStore.getState().introCountdown).toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().status).toBe('playing');

    // Start another countdown then cancel via pause()
    playSpy.mockClear();
    await usePlayerStore.getState().loadTrack(makeTrack('t-cancel'), { autoPlay: true });
    expect(usePlayerStore.getState().introCountdown?.remainingSec).toBe(4);

    usePlayerStore.getState().pause();
    expect(usePlayerStore.getState().introCountdown).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(playSpy).not.toHaveBeenCalled();
  });
});
