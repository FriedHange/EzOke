import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components/toastStore';
import { LocalMediaAdapter } from '@/core/adapters/LocalMediaAdapter';
import { PlaybackController, playbackController } from '@/core/adapters/PlaybackController';
import type { MediaSourceAdapter } from '@/core/adapters/MediaSourceAdapter';
import { AudioPipeline } from '@/core/audio/AudioPipeline';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

function createMockAudioContext() {
  const createAudioParam = (initial = 0) => ({
    value: initial,
    setTargetAtTime: vi.fn((target: number) => {
      param.value = target;
    }),
  });
  let param: { value: number; setTargetAtTime: ReturnType<typeof vi.fn> };

  const makeNode = (extra?: Record<string, unknown>) => {
    param = createAudioParam(1);
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: createAudioParam(1),
      frequency: createAudioParam(120),
      Q: createAudioParam(0.707),
      type: 'lowpass',
      buffer: null as AudioBuffer | null,
      ...extra,
    };
  };

  const context = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    sampleRate: 44100,
    destination: makeNode(),
    createGain: vi.fn(() => makeNode()),
    createChannelSplitter: vi.fn(() => makeNode()),
    createChannelMerger: vi.fn(() => makeNode()),
    createBiquadFilter: vi.fn(() => makeNode()),
    createConvolver: vi.fn(() => makeNode()),
    createBuffer: vi.fn((channels: number, length: number) => ({
      numberOfChannels: channels,
      length,
      getChannelData: vi.fn(() => new Float32Array(length)),
    })),
    createMediaElementSource: vi.fn(() => makeNode()),
    createMediaStreamSource: vi.fn(() => makeNode()),
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    close: vi.fn(async () => {
      context.state = 'closed';
    }),
  };

  return context as unknown as AudioContext;
}

describe('AudioPipeline & YouTube DSP isolation', () => {
  it('caches MediaElementAudioSourceNode per element and detaches cleanly on YouTube tracks', async () => {
    const mockCtx = createMockAudioContext();
    const AudioCtxCtor = vi.fn(function MockAudioContext() {
      return mockCtx;
    }) as unknown as typeof AudioContext;

    const pipeline = new AudioPipeline({ audioContextCtor: AudioCtxCtor });
    const audioEl = document.createElement('audio');

    await pipeline.attachLocalElement(audioEl, {
      musicGain: 1.1,
      micEnabled: false,
      micGain: 1.0,
      reverbEnabled: false,
      reverbMix: 0.2,
    });

    expect(pipeline.getState().isAttached).toBe(true);
    expect(mockCtx.createMediaElementSource).toHaveBeenCalledTimes(1);

    // Re-attaching the same element reuses WeakMap entry (never calls createMediaElementSource twice)
    await pipeline.attachLocalElement(audioEl);
    expect(mockCtx.createMediaElementSource).toHaveBeenCalledTimes(1);

    // Detaching (e.g. YouTube active) disables DSP without throwing
    pipeline.detach();
    expect(pipeline.getState().isAttached).toBe(false);

    pipeline.destroy();
  });

  it('detaches AudioPipeline when PlaybackController switches from local audio to YouTube', async () => {
    const localEl = document.createElement('audio');
    const localAdapter = {
      type: 'local-audio' as const,
      supportsAudioDsp: true,
      load: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      seekTo: vi.fn(),
      setVolume: vi.fn(),
      setPlaybackRate: vi.fn(),
      getCurrentTimeMs: vi.fn(() => 0),
      getDurationMs: vi.fn(() => 180000),
      onEnded: vi.fn(() => () => {}),
      onError: vi.fn(() => () => {}),
      destroy: vi.fn(),
      getMediaElement: vi.fn(() => localEl),
      registerBlob: vi.fn(),
      unregisterBlob: vi.fn(),
      setBlobResolver: vi.fn(),
      setNativeSrcConverter: vi.fn(),
      attachVideoContainer: vi.fn(),
    } as unknown as LocalMediaAdapter;

    const ytAdapter: MediaSourceAdapter = {
      type: 'youtube-video',
      supportsAudioDsp: false,
      load: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      seekTo: vi.fn(),
      setVolume: vi.fn(),
      setPlaybackRate: vi.fn(),
      getCurrentTimeMs: vi.fn(() => 0),
      getDurationMs: vi.fn(() => 200000),
      onEnded: vi.fn(() => () => {}),
      onError: vi.fn(() => () => {}),
      destroy: vi.fn(),
    };

    const controller = new PlaybackController({
      localAdapter,
      youtubeAdapter: ytAdapter as never,
    });
    controller.registerAdapter('youtube-video', ytAdapter);

    const localTrack: Track = {
      id: 'local-1',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Local',
      artist: 'Artist',
      durationMs: 180000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };
    const ytTrack: Track = {
      id: 'yt:abc',
      songCode: '90001',
      sourceType: 'youtube-video',
      youtubeVideoId: 'abc',
      title: 'YT',
      artist: 'Channel',
      durationMs: 200000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };

    await controller.load(localTrack);
    expect(controller.supportsAudioDsp()).toBe(true);

    await controller.load(ytTrack);
    expect(controller.supportsAudioDsp()).toBe(false);
    expect(controller.getAudioPipelineState().isAttached).toBe(false);
    expect(controller.getLocalMediaElement()).toBeNull();

    controller.destroy();
  });
});

describe('settingsStore audioFx & storage management', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await storageRepository.clearAllData();
    useToastStore.getState().clearToasts();
    usePlayerStore.getState().reset();
    useQueueStore.getState().clear();
    useSettingsStore.getState().resetSettings();
    useLibraryStore.setState({ tracks: [], isHydrated: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forwards updateAudioFx to playbackController and reverts micEnabled with toast on permission denial', async () => {
    const applySpy = vi.spyOn(playbackController, 'applyAudioFx').mockResolvedValue();

    await useSettingsStore.getState().updateAudioFx({
      musicGain: 0.85,
    });

    expect(useSettingsStore.getState().audioFx.musicGain).toBe(0.85);
    expect(applySpy).toHaveBeenCalledWith(
      expect.objectContaining({ musicGain: 0.85 }),
    );

    applySpy.mockRejectedValueOnce(new Error('Microphone permission denied.'));
    await useSettingsStore.getState().updateAudioFx({ micEnabled: true });

    expect(useSettingsStore.getState().audioFx.micEnabled).toBe(false);
    expect(useSettingsStore.getState().audioFxError).toContain('Microphone permission denied');
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Microphone monitoring unavailable');
  });

  it('provides getStorageStats, clearCachedLyrics, and clearAllData without exposing dexie to UI', async () => {
    const track: Track = {
      id: 't-store-1',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Test Track',
      artist: 'Artist',
      durationMs: 120000,
      hasBlobInDb: true,
      syncOffsetMs: 0,
      lyricsId: 't-store-1',
      isFavorite: false,
      createdAt: Date.now(),
    };
    const cachedLyrics: LyricsDocument = {
      id: 't-store-1',
      trackId: 't-store-1',
      title: 'Test Track',
      artist: 'Artist',
      isSynced: true,
      lines: [{ timeMs: 1000, text: 'Cached from LRCLIB' }],
      source: 'lrclib',
      updatedAt: Date.now(),
    };

    await storageRepository.saveTrackWithMedia(
      track,
      new Blob(['audio-data'], { type: 'audio/mpeg' }),
      'audio/mpeg',
      cachedLyrics,
    );
    await useLibraryStore.getState().hydrate();
    usePlayerStore.setState({ activeTrack: track, lyricsDoc: cachedLyrics });

    const statsBefore = await useSettingsStore.getState().getStorageStats();
    expect(statsBefore.trackCount).toBe(1);
    expect(statsBefore.cachedLyricsCount).toBe(1);

    const clearedCount = await useSettingsStore.getState().clearCachedLyrics();
    expect(clearedCount).toBe(1);
    expect(usePlayerStore.getState().lyricsDoc).toBeNull();
    expect(useSettingsStore.getState().storageStats?.cachedLyricsCount).toBe(0);
    expect(useSettingsStore.getState().storageStats?.trackCount).toBe(1);

    await useSettingsStore.getState().clearAllData();
    expect(useLibraryStore.getState().tracks).toHaveLength(0);
    expect(usePlayerStore.getState().activeTrack).toBeNull();
    expect(useSettingsStore.getState().storageStats?.trackCount).toBe(0);
  });
});
