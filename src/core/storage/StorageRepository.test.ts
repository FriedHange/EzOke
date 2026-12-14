import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';
import { LocalMediaAdapter } from '@/core/adapters/LocalMediaAdapter';
import { KaraokeFlowDB } from './db';
import { DexieStorageRepository } from './StorageRepository';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    songCode: '10001',
    sourceType: 'local-audio',
    title: 'Midnight Song',
    artist: 'The Band',
    durationMs: 210000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1700000000000,
    ...overrides,
  };
}

function makeLyrics(overrides: Partial<LyricsDocument> = {}): LyricsDocument {
  return {
    id: 'track-1',
    trackId: 'track-1',
    title: 'Midnight Song',
    artist: 'The Band',
    isSynced: true,
    rawLrc: '[00:05.00]Hello world',
    lines: [{ timeMs: 5000, text: 'Hello world' }],
    source: 'local-file',
    updatedAt: 1700000000000,
    ...overrides,
  };
}

describe('DexieStorageRepository', () => {
  let db: KaraokeFlowDB;
  let repo: DexieStorageRepository;

  beforeEach(() => {
    db = new KaraokeFlowDB(`KaraokeFlowTest_${Math.random().toString(36).slice(2)}`);
    repo = new DexieStorageRepository(db);
  });

  afterEach(async () => {
    await db.delete();
    vi.restoreAllMocks();
  });

  it('persists tracks, songCode lookup, guide vocal blobs, and deletes atomically', async () => {
    const track = makeTrack();
    const lyrics = makeLyrics();
    const blob = new Blob(['audio-data'], { type: 'audio/mpeg' });
    const guideBlob = new Blob(['vocal-stem'], { type: 'audio/mpeg' });

    await repo.saveTrackWithMedia(track, blob, 'audio/mpeg', lyrics);
    const guideKey = await repo.saveGuideVocalBlob('track-1', guideBlob, 'audio/mpeg');
    expect(guideKey).toBe('track-1:guide-vocal');

    const byCode = await repo.getTrackBySongCode('10001');
    expect(byCode?.id).toBe('track-1');
    expect(await repo.getNextSongCode()).toBe('10002');
    expect(await repo.getGuideVocalBlob('track-1')).not.toBeNull();

    const tracks = await repo.listTracks();
    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.hasBlobInDb).toBe(true);
    expect(tracks[0]?.lyricsId).toBe('track-1');

    const storedBlob = await repo.getMediaBlob('track-1');
    expect(storedBlob).not.toBeNull();

    const storedLyrics = await repo.getLyricsByTrackId('track-1');
    expect(storedLyrics?.lines[0]?.text).toBe('Hello world');

    await repo.deleteTrack('track-1');
    expect(await repo.listTracks()).toHaveLength(0);
    expect(await repo.getMediaBlob('track-1')).toBeNull();
    expect(await repo.getGuideVocalBlob('track-1')).toBeNull();
    expect(await repo.getLyricsByTrackId('track-1')).toBeUndefined();
  });

  it('persists and lists stage backgrounds without loading blobs into metadata list', async () => {
    const bgBlob = new Blob(['video-bytes'], { type: 'video/mp4' });
    await repo.saveStageBackground({
      id: 'bg-1',
      name: 'Beach Sunset Loop',
      kind: 'video',
      blob: bgBlob,
      mimeType: 'video/mp4',
      createdAt: 1700000005000,
    });

    const list = await repo.listStageBackgrounds();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'bg-1',
      name: 'Beach Sunset Loop',
      kind: 'video',
      sizeBytes: bgBlob.size,
    });
    expect('blob' in list[0]!).toBe(false);

    const full = await repo.getStageBackground('bg-1');
    expect(full?.id).toBe('bg-1');

    await repo.deleteStageBackground('bg-1');
    expect(await repo.listStageBackgrounds()).toHaveLength(0);
  });

  it('supports settings persistence, storage stats, and clearing only external cached lyrics', async () => {
    await repo.setSetting('theme', 'light');
    expect(await repo.getSetting<string>('theme')).toBe('light');

    const localTrack = makeTrack({ id: 't-local', songCode: '10001' });
    const cachedTrack = makeTrack({ id: 't-cached', songCode: '10002', createdAt: 1700000001000 });
    await repo.saveTrackWithMedia(
      localTrack,
      new Blob(['1234'], { type: 'audio/mpeg' }),
      'audio/mpeg',
      makeLyrics({ id: 't-local', trackId: 't-local', source: 'local-file' }),
    );
    await repo.saveTrackWithMedia(
      cachedTrack,
      new Blob(['123456'], { type: 'audio/mpeg' }),
      'audio/mpeg',
      makeLyrics({ id: 't-cached', trackId: 't-cached', source: 'lrclib' }),
    );

    const stats = await repo.getStorageStats();
    expect(stats.trackCount).toBe(2);
    expect(stats.lyricsCount).toBe(2);
    expect(stats.cachedLyricsCount).toBe(1);
    expect(stats.mediaBlobCount).toBe(2);
    expect(stats.mediaBytesEstimate).toBe(10);

    const cleared = await repo.clearCachedLyrics();
    expect(cleared).toBe(1);
    expect(await repo.getLyricsByTrackId('t-local')).toBeDefined();
    expect(await repo.getLyricsByTrackId('t-cached')).toBeUndefined();
    expect((await repo.getTrack('t-cached'))?.lyricsId).toBeUndefined();
  });

  it('lazily resolves media blobs in LocalMediaAdapter across sessions', async () => {
    const track = makeTrack({ id: 'lazy-1' });
    const blob = new Blob(['lazy-audio'], { type: 'audio/mpeg' });
    await repo.saveTrackWithMedia(track, blob, 'audio/mpeg');

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:lazy-1');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const adapter = new LocalMediaAdapter({
      blobResolver: (trackId) => repo.getMediaBlob(trackId),
    });

    const loadPromise = adapter.load(track);
    await vi.waitFor(() => expect(adapter.getMediaElement()).not.toBeNull());
    adapter.getMediaElement()!.dispatchEvent(new Event('loadedmetadata'));
    await loadPromise;

    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    adapter.destroy();
  });
});
