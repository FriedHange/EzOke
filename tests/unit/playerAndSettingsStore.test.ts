import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { lyricsService } from '@/core/lyrics/LyricsService';
import { usePlayerStore } from '@/store/playerStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { Track } from '@/types/track';

describe('settingsStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useSettingsStore.getState().resetSettings();
  });

  it('syncs theme to [data-theme] and theme-color meta tag', () => {
    expect(useSettingsStore.getState().theme).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    useSettingsStore.getState().setTheme('light');
    expect(useSettingsStore.getState().theme).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-kf-theme]');
    expect(meta?.content).toBe('#EFEFE9');

    const next = useSettingsStore.getState().toggleTheme();
    expect(next).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(meta?.content).toBe('#161920');
  });

  it('clamps lyricFontScale between 0.75 and 1.75', () => {
    expect(useSettingsStore.getState().lyricFontScale).toBe(1.0);
    useSettingsStore.getState().setLyricFontScale(2.5);
    expect(useSettingsStore.getState().lyricFontScale).toBe(1.75);
    useSettingsStore.getState().setLyricFontScale(0.2);
    expect(useSettingsStore.getState().lyricFontScale).toBe(0.75);
    useSettingsStore.getState().setLyricFontScale(1.25);
    expect(useSettingsStore.getState().lyricFontScale).toBe(1.25);
  });
});

describe('playerStore', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    usePlayerStore.getState().reset();
  });

  it('never stores currentTimeMs in Zustand state and reads synchronously via getCurrentTimeMs()', () => {
    const state = usePlayerStore.getState();
    expect('currentTimeMs' in state).toBe(false);

    vi.spyOn(playbackController, 'getCurrentTimeMs').mockReturnValue(42350);
    expect(usePlayerStore.getState().getCurrentTimeMs()).toBe(42350);
  });

  it('applies unsynced lyrics when plainText is omitted', async () => {
    const applied = await usePlayerStore.getState().applyLyrics({
      id: 'lyrics-1',
      title: 'Test Song',
      artist: 'Test Artist',
      isSynced: false,
      lines: [],
      source: 'manual',
      updatedAt: Date.now(),
    });

    expect(applied.ok).toBe(true);
    expect(usePlayerStore.getState().lyricsDoc?.plainText).toBeUndefined();
  });

  it('loads track, wires playback controls, and clamps syncOffsetMs', async () => {
    const sampleTrack: Track = {
      id: 'track-1',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Test Song',
      artist: 'Test Artist',
      durationMs: 180000,
      syncOffsetMs: 200,
      isFavorite: false,
      createdAt: Date.now(),
    };

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(182000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(true);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
    vi.spyOn(playbackController, 'play').mockResolvedValue();
    const pauseSpy = vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
    const seekSpy = vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});

    await usePlayerStore.getState().loadTrack(sampleTrack);

    const afterLoad = usePlayerStore.getState();
    expect(afterLoad.status).toBe('paused');
    expect(afterLoad.durationMs).toBe(182000);
    expect(afterLoad.supportsAudioDsp).toBe(true);
    expect(afterLoad.syncOffsetMs).toBe(200);

    await usePlayerStore.getState().play();
    expect(usePlayerStore.getState().status).toBe('playing');

    usePlayerStore.getState().pause();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().status).toBe('paused');

    usePlayerStore.getState().seekTo(50000);
    expect(seekSpy).toHaveBeenCalledWith(50000);

    usePlayerStore.getState().nudgeSyncOffset(100);
    expect(usePlayerStore.getState().syncOffsetMs).toBe(300);
    expect(usePlayerStore.getState().activeTrack?.syncOffsetMs).toBe(300);

    usePlayerStore.getState().setSyncOffsetMs(99999);
    expect(usePlayerStore.getState().syncOffsetMs).toBe(60000);
    usePlayerStore.getState().setSyncOffsetMs(-99999);
    expect(usePlayerStore.getState().syncOffsetMs).toBe(-60000);
  });

  it('resets syncOffsetMs cleanly when loading the next song so delays never carry over', async () => {
    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(200000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });

    const songA: Track = {
      id: 'track-a',
      songCode: '10011',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'aqz-KE-bpKQ',
      title: 'Song A',
      artist: 'Artist A',
      durationMs: 200000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };
    const songB: Track = {
      id: 'track-b',
      songCode: '10012',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'dQw4w9WgXcQ',
      title: 'Song B',
      artist: 'Artist B',
      durationMs: 210000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };

    await usePlayerStore.getState().loadTrack(songA);
    usePlayerStore.getState().setSyncOffsetMs(-15000);
    expect(usePlayerStore.getState().syncOffsetMs).toBe(-15000);

    await usePlayerStore.getState().loadTrack(songB);
    expect(usePlayerStore.getState().activeTrack?.id).toBe('track-b');
    expect(usePlayerStore.getState().syncOffsetMs).toBe(0);
    expect(usePlayerStore.getState().activeTrack?.syncOffsetMs).toBe(0);
  });

  it('loads local audio + .lrc file via loadLocalFiles', async () => {
    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(95000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(true);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
    const registerSpy = vi.spyOn(playbackController, 'registerLocalBlob');

    const audioFile = new File(['dummy'], 'Neon Nights - Starlight.mp3', { type: 'audio/mpeg' });
    const lrcFile = new File(['[00:05.00] Hello stage'], 'Neon Nights - Starlight.lrc', {
      type: 'text/plain',
    });
    Object.defineProperty(lrcFile, 'text', {
      value: async () => '[00:05.00] Hello stage',
    });

    const loaded = await usePlayerStore.getState().loadLocalFiles(audioFile, lrcFile);

    expect(loaded).not.toBeNull();
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().activeTrack?.title).toBe('Starlight');
    expect(usePlayerStore.getState().activeTrack?.artist).toBe('Neon Nights');
    expect(usePlayerStore.getState().lyricsDoc?.lines).toEqual([
      { timeMs: 5000, text: 'Hello stage' },
    ]);
  });
});
