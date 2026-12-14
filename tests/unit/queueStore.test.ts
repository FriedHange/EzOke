import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components/toastStore';
import { playbackController } from '@/core/adapters/PlaybackController';
import { mapYouTubeError } from '@/core/adapters/YouTubeMediaAdapter';
import { lyricsService } from '@/core/lyrics/LyricsService';
import { storageRepository } from '@/core/storage/StorageRepository';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { Track } from '@/types/track';

function makeLocalAudio(id: string, title: string): Track {
  return {
    id,
    songCode: '10001',
    sourceType: 'local-audio',
    title,
    artist: 'Local Artist',
    durationMs: 180000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

function makeYouTubeTrack(videoId: string, title: string): Track {
  return {
    id: `yt:${videoId}`,
    songCode: '90002',
    sourceType: 'youtube-pip',
    youtubeVideoId: videoId,
    title,
    artist: 'Karaoke Channel',
    durationMs: 210000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

function makeLocalVideo(id: string, title: string): Track {
  return {
    id,
    songCode: '10003',
    sourceType: 'local-video',
    title,
    artist: 'Stage Video',
    durationMs: 240000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

describe('queueStore & mixed playback integration', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await storageRepository.clearAllData();
    useToastStore.getState().clearToasts();
    usePlayerStore.getState().reset();
    useQueueStore.setState({
      items: [],
      history: [],
      currentQueueId: null,
    });

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'play').mockResolvedValue();
    vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
    vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(200000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockImplementation(() => {
      const sourceType = usePlayerStore.getState().activeTrack?.sourceType;
      return sourceType !== 'youtube-pip' && sourceType !== 'youtube-video';
    });
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enqueues mixed local + YouTube tracks, supports playNext, reorder, moveItem, remove, and clear', async () => {
    const localMp3 = makeLocalAudio('local-1', 'Local Ballad');
    const ytTrack = makeYouTubeTrack('abc123', 'YouTube Hit');
    const localMp4 = makeLocalVideo('video-1', 'Local Video');
    const playNextTrack = makeLocalAudio('local-2', 'Cut In Line');

    await useQueueStore.getState().playNow(localMp3, 'Alice');
    useQueueStore.getState().enqueue(ytTrack, 'Bob');
    useQueueStore.getState().enqueue(localMp4, 'Cara');
    useQueueStore.getState().playNext(playNextTrack, 'Dan');

    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual([
      'local-1',
      'local-2',
      'yt:abc123',
      'video-1',
    ]);
    expect(useQueueStore.getState().items[0].addedBy).toBe('Alice');
    expect(useQueueStore.getState().getNextItem()?.track.id).toBe('local-2');

    // Reorder index 3 -> index 1
    useQueueStore.getState().reorder(3, 1);
    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual([
      'local-1',
      'video-1',
      'local-2',
      'yt:abc123',
    ]);

    const ytItemId = useQueueStore.getState().items[3].queueId;
    useQueueStore.getState().moveItem(ytItemId, 'up');
    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual([
      'local-1',
      'video-1',
      'yt:abc123',
      'local-2',
    ]);

    useQueueStore.getState().remove(useQueueStore.getState().items[1].queueId);
    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual([
      'local-1',
      'yt:abc123',
      'local-2',
    ]);

    useQueueStore.getState().clear();
    expect(useQueueStore.getState().items).toEqual([]);
    expect(useQueueStore.getState().currentQueueId).toBeNull();
  });

  it('auto-advances mixed queue on track end and restores history on playPrevious', async () => {
    const localMp3 = makeLocalAudio('local-1', 'Song One');
    const ytTrack = makeYouTubeTrack('yt123', 'Song Two');
    const localMp4 = makeLocalVideo('video-1', 'Song Three');

    await useQueueStore.getState().playNow(localMp3);
    useQueueStore.getState().enqueue(ytTrack);
    useQueueStore.getState().enqueue(localMp4);

    expect(usePlayerStore.getState().activeTrack?.id).toBe('local-1');

    // Advance from local-1 -> yt:yt123
    await useQueueStore.getState().advanceNext();
    expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:yt123');
    expect(useQueueStore.getState().history.map((h) => h.track.id)).toEqual(['local-1']);

    // Advance from yt:yt123 -> video-1
    await useQueueStore.getState().advanceNext();
    expect(usePlayerStore.getState().activeTrack?.id).toBe('video-1');
    expect(useQueueStore.getState().history.map((h) => h.track.id)).toEqual([
      'local-1',
      'yt:yt123',
    ]);

    // playPrevious restores yt:yt123
    await useQueueStore.getState().playPrevious();
    expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:yt123');
    expect(useQueueStore.getState().history.map((h) => h.track.id)).toEqual(['local-1']);

    // Finish remaining items
    await useQueueStore.getState().advanceNext();
    expect(usePlayerStore.getState().activeTrack?.id).toBe('video-1');
    const finalAdvance = await useQueueStore.getState().advanceNext();
    expect(finalAdvance).toBeNull();
    expect(useQueueStore.getState().items).toHaveLength(0);
    expect(useQueueStore.getState().currentQueueId).toBeNull();
  });

  it('triggers auto-advance when playbackController emits ended', async () => {
    const t1 = makeLocalAudio('t1', 'First');
    const t2 = makeYouTubeTrack('v2', 'Second');

    await useQueueStore.getState().playNow(t1);
    useQueueStore.getState().enqueue(t2);

    const listeners = (playbackController as unknown as { endedListeners: Set<() => void> })
      .endedListeners;
    for (const cb of listeners) {
      cb();
    }

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:v2');
  });

  it('surfaces non-embeddable YouTube error toast with Skip to next action when queue has next item', async () => {
    const blockedYt = makeYouTubeTrack('blocked99', 'Blocked Video');
    const nextLocal = makeLocalAudio('fallback-1', 'Fallback Song');

    await useQueueStore.getState().playNow(blockedYt);
    useQueueStore.getState().enqueue(nextLocal);

    const errListeners = (
      playbackController as unknown as { errorListeners: Set<(err: Error) => void> }
    ).errorListeners;
    const ytErr = mapYouTubeError(150);
    for (const cb of errListeners) {
      cb(ytErr);
    }

    expect(usePlayerStore.getState().status).toBe('error');
    expect(usePlayerStore.getState().isEmbedBlocked).toBe(true);
    expect(usePlayerStore.getState().errorMessage).toContain('150');

    const toasts = useToastStore.getState().toasts;
    const embedToast = toasts.find((toast) => toast.action?.label === 'Skip to next');
    expect(embedToast).toBeDefined();

    embedToast?.action?.onClick();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(usePlayerStore.getState().activeTrack?.id).toBe('fallback-1');
  });

  it('stopCurrent stops playback, dequeues only current track, and preserves remaining queue', async () => {
    const t1 = makeLocalAudio('stop-1', 'Current Song');
    const t2 = makeLocalAudio('stop-2', 'Next Queued');

    await useQueueStore.getState().playNow(t1);
    useQueueStore.getState().enqueue(t2);
    expect(usePlayerStore.getState().activeTrack?.id).toBe('stop-1');

    useQueueStore.getState().stopCurrent();

    expect(usePlayerStore.getState().activeTrack).toBeNull();
    expect(usePlayerStore.getState().status).toBe('idle');
    expect(useQueueStore.getState().currentQueueId).toBeNull();
    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual(['stop-2']);
    expect(useQueueStore.getState().history.map((item) => item.track.id)).toEqual(['stop-1']);
  });

  it('clears stage (activeTrack, lyrics, YT) after last song ends or is seeked to end, and auto-advances next enqueue', async () => {
    const t1 = makeYouTubeTrack('seek-1', 'Ending YT Track');
    const t2 = makeYouTubeTrack('seekNext2', 'Queued After Seek');

    await useQueueStore.getState().playNow(t1);
    usePlayerStore.setState({
      durationMs: 120000,
      status: 'paused',
      youtubeDisplayMode: 'pip',
      lyricsDoc: {
        id: 'yt:seek-1',
        title: 'Ending YT Track',
        artist: 'Artist',
        isSynced: true,
        lines: [{ timeMs: 1000, text: 'Lyric line' }],
        source: 'lrclib',
        updatedAt: 1000,
      },
    });

    // Seek directly to the end (within final 250ms) -> clears YouTube player and lyrics
    usePlayerStore.getState().seekTo(120000);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().status).toBe('ended');
    expect(usePlayerStore.getState().activeTrack).toBeNull();
    expect(usePlayerStore.getState().lyricsDoc).toBeNull();
    expect(usePlayerStore.getState().youtubeDisplayMode).toBe('hidden');
    expect(useQueueStore.getState().currentQueueId).toBeNull();

    // Enqueue a brand new track after stage cleared -> should auto-start new track
    useQueueStore.getState().enqueue(t2);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:seekNext2');
    expect(useQueueStore.getState().currentQueueId).not.toBeNull();
  });
});
