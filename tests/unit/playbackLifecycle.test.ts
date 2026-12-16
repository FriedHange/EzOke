import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalMediaAdapter } from '@/core/adapters/LocalMediaAdapter';
import { MidiKaraokeAdapter } from '@/core/adapters/MidiKaraokeAdapter';
import { PlaybackController, playbackController } from '@/core/adapters/PlaybackController';
import { RemoteAudioAdapter } from '@/core/adapters/RemoteAudioAdapter';
import { YouTubeMediaAdapter } from '@/core/adapters/YouTubeMediaAdapter';
import type { YTNamespace, YTPlayer, YTPlayerOptions } from '@/core/adapters/youtubeLoader';
import { registerPlaybackLifecycleGuards } from '@/core/platform/playbackLifecycle';
import { usePlayerStore } from '@/store/playerStore';
import type { Track } from '@/types/track';

function createMockYTNamespace() {
  let capturedOptions: YTPlayerOptions | null = null;
  const mockPlayer: YTPlayer = {
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    stopVideo: vi.fn(),
    seekTo: vi.fn(),
    setVolume: vi.fn(),
    setPlaybackRate: vi.fn(),
    getCurrentTime: vi.fn(() => 10),
    getDuration: vi.fn(() => 180),
    loadVideoById: vi.fn(),
    destroy: vi.fn(),
  };

  const PlayerCtor = function (
    el: HTMLElement | string,
    options: YTPlayerOptions,
  ): YTPlayer {
    capturedOptions = options;
    if (el instanceof HTMLElement) {
      const iframe = document.createElement('iframe');
      el.appendChild(iframe);
    }
    return mockPlayer;
  } as unknown as YTNamespace['Player'];

  const YT: YTNamespace = {
    PlayerState: {
      UNSTARTED: -1,
      ENDED: 0,
      PLAYING: 1,
      PAUSED: 2,
      BUFFERING: 3,
      CUED: 5,
    },
    Player: PlayerCtor,
  };

  return {
    YT,
    mockPlayer,
    getOptions: () => capturedOptions,
  };
}

describe('playbackLifecycle & adapter stop teardown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    usePlayerStore.getState().reset();
  });

  it('triggers hard stop on pagehide, beforeunload, and persisted pageshow, and pauses when hidden', () => {
    const onHardStop = vi.fn();
    const onBackgroundPause = vi.fn();
    const cleanup = registerPlaybackLifecycleGuards({ onHardStop, onBackgroundPause });

    window.dispatchEvent(new Event('pagehide'));
    expect(onHardStop).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('beforeunload'));
    expect(onHardStop).toHaveBeenCalledTimes(2);

    const nonPersistedShow = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(nonPersistedShow, 'persisted', { value: false });
    window.dispatchEvent(nonPersistedShow);
    expect(onHardStop).toHaveBeenCalledTimes(2);

    const persistedShow = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(persistedShow, 'persisted', { value: true });
    window.dispatchEvent(persistedShow);
    expect(onHardStop).toHaveBeenCalledTimes(3);

    const origVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onBackgroundPause).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onBackgroundPause).toHaveBeenCalledTimes(1);

    cleanup();

    window.dispatchEvent(new Event('pagehide'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onHardStop).toHaveBeenCalledTimes(3);
    expect(onBackgroundPause).toHaveBeenCalledTimes(1);

    if (origVisibility) {
      Object.defineProperty(document, 'visibilityState', origVisibility);
    } else {
      delete (document as { visibilityState?: unknown }).visibilityState;
    }
  });

  it('tears down YouTube player and removes iframe on stop()', async () => {
    const { YT, mockPlayer, getOptions } = createMockYTNamespace();
    const adapter = new YouTubeMediaAdapter({ apiLoader: async () => YT });
    const container = document.createElement('div');
    document.body.appendChild(container);
    adapter.attachContainer(container);

    const ytTrack: Track = {
      id: 'yt:dQw4w9WgXcQ',
      songCode: '10011',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'dQw4w9WgXcQ',
      title: 'Test YT',
      artist: 'Artist',
      durationMs: 180000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1000,
    };

    const loadPromise = adapter.load(ytTrack);
    await vi.waitFor(() => expect(getOptions()).not.toBeNull());
    getOptions()!.events?.onReady?.({ target: mockPlayer });
    await loadPromise;

    expect(container.querySelector('iframe')).not.toBeNull();

    adapter.stop();
    expect(mockPlayer.stopVideo).toHaveBeenCalledTimes(1);
    expect(mockPlayer.destroy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('iframe')).toBeNull();

    container.remove();
  });

  it('stops LocalMediaAdapter and RemoteAudioAdapter cleanly and unloads them from PlaybackController', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stop-test');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const localAdapter = new LocalMediaAdapter();
    localAdapter.registerBlob('local-stop', new Blob(['mp3'], { type: 'audio/mpeg' }));

    const localTrack: Track = {
      id: 'local-stop',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Local Stop',
      artist: 'Artist',
      durationMs: 120000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1000,
    };

    const localLoad = localAdapter.load(localTrack);
    await vi.waitFor(() => expect(localAdapter.getMediaElement()).not.toBeNull());
    const localEl = localAdapter.getMediaElement()!;
    localEl.dispatchEvent(new Event('loadedmetadata'));
    await localLoad;

    localAdapter.stop();
    expect(localAdapter.getMediaElement()).toBeNull();
    expect(revokeSpy).toHaveBeenCalledWith('blob:stop-test');

    const remoteAdapter = new RemoteAudioAdapter();
    const remoteLoad = remoteAdapter.load({
      id: 'remote-stop',
      songCode: '10002',
      sourceType: 'remote-audio',
      remoteAudioUrl: 'https://cdn.example.com/song.mp3',
      title: 'Remote Stop',
      artist: 'Artist',
      durationMs: 120000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1000,
    });
    await vi.waitFor(() => expect(remoteAdapter.getMediaElement()).not.toBeNull());
    remoteAdapter.getMediaElement()!.dispatchEvent(new Event('loadedmetadata'));
    await remoteLoad;

    remoteAdapter.stop();
    expect(remoteAdapter.getMediaElement()).toBeNull();
  });

  it('suspends AudioContext on MidiKaraokeAdapter pause() and stop(), and playerStore.reset() calls unload()', async () => {
    const midiAdapter = new MidiKaraokeAdapter();
    const suspendSpy = vi.fn(async () => {});
    const mockCtx = {
      state: 'running' as AudioContextState,
      suspend: suspendSpy,
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    } as unknown as AudioContext;

    (midiAdapter as unknown as { audioCtx: AudioContext }).audioCtx = mockCtx;
    (midiAdapter as unknown as { isPlaying: boolean }).isPlaying = true;
    midiAdapter.pause();
    expect(suspendSpy).toHaveBeenCalledTimes(1);

    midiAdapter.stop();
    expect(suspendSpy).toHaveBeenCalledTimes(2);

    const controller = new PlaybackController({ midiAdapter });
    controller.unload();
    expect(suspendSpy).toHaveBeenCalledTimes(3);

    const unloadSpy = vi.spyOn(playbackController, 'unload').mockImplementation(() => {});
    usePlayerStore.getState().reset();
    expect(unloadSpy).toHaveBeenCalledTimes(1);
  });
});
