import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/types/track';
import { LocalMediaAdapter } from './LocalMediaAdapter';
import { PlaybackController } from './PlaybackController';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    songCode: '10001',
    sourceType: 'local-audio',
    title: 'Test Song',
    artist: 'Test Artist',
    durationMs: 180000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1700000000000,
    ...overrides,
  };
}

describe('LocalMediaAdapter & PlaybackController', () => {
  let urlCounter = 0;
  let createObjectURLSpy: ReturnType<typeof vi.spyOn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    urlCounter = 0;
    createObjectURLSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:mock-${++urlCounter}`);
    revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads local audio, revokes previous blob URL on reload, and cleans up on destroy', async () => {
    const adapter = new LocalMediaAdapter();
    expect(adapter.supportsAudioDsp).toBe(true);

    const track1 = makeTrack({ id: 't1', songCode: '10001' });
    const track2 = makeTrack({ id: 't2', songCode: '10002' });
    adapter.registerBlob('t1', new Blob(['a'], { type: 'audio/mp3' }));
    adapter.registerBlob('t2', new Blob(['b'], { type: 'audio/mp3' }));

    const loadPromise1 = adapter.load(track1);
    await vi.waitFor(() => expect(adapter.getMediaElement()).not.toBeNull());
    const el1 = adapter.getMediaElement()!;
    expect(el1.tagName).toBe('AUDIO');
    el1.dispatchEvent(new Event('loadedmetadata'));
    await loadPromise1;

    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).not.toHaveBeenCalled();

    const loadPromise2 = adapter.load(track2);
    await vi.waitFor(() => expect(adapter.getMediaElement()).not.toBe(el1));
    const el2 = adapter.getMediaElement()!;
    el2.dispatchEvent(new Event('loadedmetadata'));
    await loadPromise2;

    expect(createObjectURLSpy).toHaveBeenCalledTimes(2);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-1');

    adapter.destroy();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-2');
    expect(adapter.getMediaElement()).toBeNull();
  });

  it('attaches and detaches video element to container and clamps playback controls', async () => {
    const controller = new PlaybackController();
    const container = document.createElement('div');
    controller.attachVideoContainer(container);

    const videoTrack = makeTrack({ id: 'v1', songCode: '10003', sourceType: 'local-video' });
    controller.registerLocalBlob('v1', new Blob(['v'], { type: 'video/mp4' }));

    const loadPromise = controller.load(videoTrack);
    await vi.waitFor(() => expect(controller.getLocalMediaElement()).not.toBeNull());
    const videoEl = controller.getLocalMediaElement()!;
    expect(videoEl.tagName).toBe('VIDEO');
    expect(container.contains(videoEl)).toBe(true);

    Object.defineProperty(videoEl, 'duration', { value: 120, configurable: true });
    videoEl.dispatchEvent(new Event('loadedmetadata'));
    await loadPromise;

    controller.setVolume(1.8);
    expect(videoEl.volume).toBe(1);
    controller.setPlaybackRate(0.2);
    expect(videoEl.playbackRate).toBe(0.5);
    controller.seekTo(50000);
    expect(videoEl.currentTime).toBe(50);
    expect(controller.getCurrentTimeMs()).toBe(50000);
    expect(controller.getDurationMs()).toBe(120000);

    const endedSpy = vi.fn();
    controller.onEnded(endedSpy);
    videoEl.dispatchEvent(new Event('ended'));
    expect(endedSpy).toHaveBeenCalledTimes(1);

    controller.attachVideoContainer(null);
    expect(container.contains(videoEl)).toBe(false);

    controller.destroy();
  });

  it('loads optional Demucs guide vocal stem and revokes both blob URLs on destroy', async () => {
    const adapter = new LocalMediaAdapter();
    const track = makeTrack({
      id: 'stem-1',
      songCode: '10004',
      guideVocalBlobKey: 'stem-1:guide-vocal',
    });
    adapter.registerBlob('stem-1', new Blob(['inst'], { type: 'audio/mp3' }));
    adapter.registerGuideVocalBlob('stem-1', new Blob(['vocals'], { type: 'audio/mp3' }));

    let loadedEls = 0;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreate(tagName);
      if (tagName === 'audio') {
        loadedEls += 1;
        queueMicrotask(() => el.dispatchEvent(new Event('loadedmetadata')));
      }
      return el;
    });

    await adapter.load(track);
    expect(loadedEls).toBe(2);
    adapter.setGuideVocalLevel(0.6);
    expect(adapter.getGuideVocalLevel()).toBe(0.6);

    adapter.destroy();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-1');
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-2');
  });
});
