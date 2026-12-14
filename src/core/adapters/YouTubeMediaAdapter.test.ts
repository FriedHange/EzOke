import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/types/track';
import { LocalMediaAdapter } from './LocalMediaAdapter';
import { PlaybackController } from './PlaybackController';
import { YouTubeMediaAdapter, YouTubePlayerError } from './YouTubeMediaAdapter';
import type { YTNamespace, YTPlayer, YTPlayerOptions } from './youtubeLoader';

function makeYouTubeTrack(
  videoId = 'dQw4w9WgXcQ',
  sourceType: 'youtube-pip' | 'youtube-video' = 'youtube-video',
): Track {
  return {
    id: `yt:${videoId}`,
    songCode: '90001',
    sourceType,
    youtubeVideoId: videoId,
    title: 'Karaoke Song',
    artist: 'Karaoke Channel',
    durationMs: 212000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1700000000000,
  };
}

function createMockYTNamespace() {
  let capturedOptions: YTPlayerOptions | null = null;
  let playerConstructCount = 0;
  const mockPlayer: YTPlayer = {
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    seekTo: vi.fn(),
    setVolume: vi.fn(),
    setPlaybackRate: vi.fn(),
    getCurrentTime: vi.fn(() => 42.5),
    getDuration: vi.fn(() => 212),
    loadVideoById: vi.fn(),
    destroy: vi.fn(),
  };

  const PlayerCtor = function (
    el: HTMLElement | string,
    options: YTPlayerOptions,
  ): YTPlayer {
    playerConstructCount += 1;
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
    getConstructCount: () => playerConstructCount,
  };
}

describe('YouTubeMediaAdapter & PlaybackController switching', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('waits for deferred container mount, enforces supportsAudioDsp=false, and reuses YT.Player', async () => {
    const { YT, mockPlayer, getOptions, getConstructCount } = createMockYTNamespace();
    const adapter = new YouTubeMediaAdapter({ apiLoader: async () => YT });
    expect(adapter.supportsAudioDsp).toBe(false);

    // Load before container mounts — must wait cleanly instead of throwing
    const loadPromise = adapter.load(makeYouTubeTrack('firstId', 'youtube-pip'));

    const container = document.createElement('div');
    document.body.appendChild(container);
    adapter.attachContainer(container);

    await vi.waitFor(() => expect(getOptions()).not.toBeNull());
    const options = getOptions()!;
    expect(options.playerVars).toEqual({
      autoplay: 1,
      controls: 1,
      modestbranding: 1,
      rel: 0,
      playsinline: 1,
      enablejsapi: 1,
    });

    options.events?.onReady?.({ target: mockPlayer });
    await loadPromise;

    expect(adapter.type).toBe('youtube-pip');
    expect(adapter.getCurrentTimeMs()).toBe(42500);
    expect(adapter.getDurationMs()).toBe(212000);

    // Second track reuses existing player via loadVideoById
    await adapter.load(makeYouTubeTrack('secondId', 'youtube-video'));
    expect(getConstructCount()).toBe(1);
    expect(mockPlayer.loadVideoById).toHaveBeenCalledWith('secondId');
    expect(adapter.type).toBe('youtube-video');

    const endedSpy = vi.fn();
    adapter.onEnded(endedSpy);
    options.events?.onStateChange?.({ target: mockPlayer, data: YT.PlayerState.ENDED });
    expect(endedSpy).toHaveBeenCalledTimes(1);

    adapter.destroy();
    expect(mockPlayer.destroy).toHaveBeenCalledTimes(1);
    container.remove();
  });

  it('maps error codes 101 and 150 to non-embeddable YouTubePlayerError', async () => {
    const { YT, mockPlayer, getOptions } = createMockYTNamespace();
    const adapter = new YouTubeMediaAdapter({ apiLoader: async () => YT });
    adapter.attachContainer(document.createElement('div'));

    const loadPromise = adapter.load(makeYouTubeTrack('blocked123'));
    await vi.waitFor(() => expect(getOptions()).not.toBeNull());
    getOptions()!.events?.onError?.({ target: mockPlayer, data: 150 });

    await expect(loadPromise).rejects.toBeInstanceOf(YouTubePlayerError);
    await expect(loadPromise).rejects.toMatchObject({
      code: 150,
      isEmbedBlocked: true,
    });
  });

  it('tears down local adapter and revokes blob URL when switching to YouTube', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local-track');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const localAdapter = new LocalMediaAdapter();
    const { YT, mockPlayer, getOptions } = createMockYTNamespace();
    const youtubeAdapter = new YouTubeMediaAdapter({ apiLoader: async () => YT });

    const controller = new PlaybackController({ localAdapter, youtubeAdapter });
    controller.registerLocalBlob('local-1', new Blob(['mp3'], { type: 'audio/mpeg' }));

    const localLoad = controller.load({
      id: 'local-1',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Local',
      artist: 'Artist',
      durationMs: 60000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1,
    });
    await vi.waitFor(() => expect(localAdapter.getMediaElement()).not.toBeNull());
    localAdapter.getMediaElement()!.dispatchEvent(new Event('loadedmetadata'));
    await localLoad;
    expect(controller.supportsAudioDsp()).toBe(true);
    expect(controller.getLocalMediaElement()).not.toBeNull();

    controller.attachYouTubeContainer(document.createElement('div'));
    const ytLoad = controller.load(makeYouTubeTrack());
    await vi.waitFor(() => expect(getOptions()).not.toBeNull());
    getOptions()!.events?.onReady?.({ target: mockPlayer });
    await ytLoad;

    expect(revokeSpy).toHaveBeenCalledWith('blob:local-track');
    expect(controller.supportsAudioDsp()).toBe(false);
    expect(controller.getLocalMediaElement()).toBeNull();
  });
});
