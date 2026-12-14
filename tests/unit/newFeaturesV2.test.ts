import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { parseLrc } from '@/core/lyrics/lrcParser';
import { lyricsService } from '@/core/lyrics/LyricsService';
import {
  stripParentheticalsFromDocument,
  stripParentheticalsFromText,
  stripParentheticalsFromWords,
} from '@/core/lyrics/parentheticalFilter';
import { parseTtml } from '@/core/lyrics/ttmlParser';
import {
  clearClientSessionCookie,
  clearHostSessionCookie,
  loadClientSessionCookie,
  loadHostSessionCookie,
  saveClientSessionCookie,
  saveHostSessionCookie,
} from '@/core/platform/sessionCookies';
import { storageRepository } from '@/core/storage/StorageRepository';
import { parseRoomJoinCredentials } from '@/core/sync/qrJoinParser';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { hasDisplayableSongCode, type Track } from '@/types/track';

describe('QR Join Credential Parser (link stripping)', () => {
  it('strips domain and path from full /join QR URLs and extracts roomId + joinSecret', () => {
    const parsed = parseRoomJoinCredentials(
      'https://karaokeflow.vercel.app/join?room=k7m9p2x4&t=secretToken123',
    );
    expect(parsed).toEqual({
      roomId: 'K7M9P2X4',
      joinSecret: 'secretToken123',
    });
  });

  it('extracts roomId and PIN from /remote URLs and compact credential strings', () => {
    expect(
      parseRoomJoinCredentials('https://example.com/remote/ABCD1234?pin=4567&mode=lan&lan=ws://192.168.1.5:8787'),
    ).toEqual({
      roomId: 'ABCD1234',
      joinPin: '4567',
      mode: 'lan',
      lanUrl: 'ws://192.168.1.5:8787',
    });

    expect(parseRoomJoinCredentials('K7M9P2X4:1234')).toEqual({
      roomId: 'K7M9P2X4',
      joinPin: '1234',
    });
  });
});

describe('Parenthetical Lyrics Removal', () => {
  it('strips parenthetical background vocals from text, words, LRC, and TTML', () => {
    expect(stripParentheticalsFromText('Hold me now (ooh yeah) tonight')).toBe('Hold me now tonight');
    expect(stripParentheticalsFromText('(Background ad-lib only)')).toBe('');

    const words = stripParentheticalsFromWords([
      { timeMs: 1000, text: 'Hold' },
      { timeMs: 1500, text: '(ooh' },
      { timeMs: 1900, text: 'yeah)' },
      { timeMs: 2400, text: 'now' },
    ]);
    expect(words.map((w) => w.text)).toEqual(['Hold', 'now']);

    const lrcDoc = parseLrc(
      [
        '[00:05.00] First line (yeah yeah)',
        '[00:10.00] (Only background vocals)',
        '[00:15.00] Clean line',
      ].join('\n'),
    );
    expect(lrcDoc.lines.map((l) => l.text)).toEqual(['First line', 'Clean line']);

    const ttml = `
      <tt xmlns="http://www.w3.org/ns/ttml">
        <body>
          <div>
            <p begin="00:05.000" end="00:08.000">
              <span begin="00:05.000" end="00:05.800">Hello </span>
              <span begin="00:06.000" end="00:06.800">(oh </span>
              <span begin="00:06.800" end="00:07.500">baby) </span>
              <span begin="00:07.500" end="00:08.000">world</span>
            </p>
            <p begin="00:09.000" end="00:10.000">
              <span begin="00:09.000" end="00:10.000">(ooh)</span>
            </p>
          </div>
        </body>
      </tt>
    `;
    const ttmlDoc = parseTtml(ttml);
    expect(ttmlDoc?.lines).toHaveLength(1);
    expect(ttmlDoc?.lines[0]?.text).toBe('Hello world');
    expect(stripParentheticalsFromDocument(lrcDoc).lines).toHaveLength(2);
  });
});

describe('Session Cookie Auto-Login Persistence', () => {
  beforeEach(() => {
    clearClientSessionCookie();
    clearHostSessionCookie();
  });

  afterEach(() => {
    clearClientSessionCookie();
    clearHostSessionCookie();
  });

  it('persists and clears client and host room sessions', () => {
    saveClientSessionCookie({
      roomId: 'K7M9P2X4',
      nickname: 'Carl',
      joinSecret: 'tok-999',
      mode: 'online',
    });
    expect(loadClientSessionCookie()).toMatchObject({
      roomId: 'K7M9P2X4',
      nickname: 'Carl',
      joinSecret: 'tok-999',
      mode: 'online',
    });

    clearClientSessionCookie();
    expect(loadClientSessionCookie()).toBeNull();

    saveHostSessionCookie({
      roomId: 'HOST1234',
      joinSecret: 'sec-123',
      joinPin: '4321',
      isRoomLocked: false,
      transportMode: 'online',
      isHostActive: true,
    });
    expect(loadHostSessionCookie()).toMatchObject({
      roomId: 'HOST1234',
      joinPin: '4321',
      isHostActive: true,
    });
  });
});

describe('Online Song Code Display, Songbook Saving & Auto-Start After Ended', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await storageRepository.clearAllData();
    usePlayerStore.getState().reset();
    useLibraryStore.setState({ tracks: [], isHydrated: true });
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'play').mockResolvedValue();
    vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
    vi.spyOn(playbackController, 'seekTo').mockImplementation(() => {});
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(200000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(false);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
  });

  it('suppresses 90000 and empty song codes while allowing real 5-digit songbook codes', () => {
    expect(hasDisplayableSongCode('')).toBe(false);
    expect(hasDisplayableSongCode('90000')).toBe(false);
    expect(hasDisplayableSongCode('10001')).toBe(true);
  });

  it('saves online tracks to the songbook with a real songCode and tweaked syncOffsetMs', async () => {
    const ytTrack: Track = {
      id: 'yt:abc12345678',
      songCode: '',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'abc12345678',
      title: 'Open Arms',
      artist: 'Journey',
      durationMs: 200000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };

    const saved = await useLibraryStore.getState().saveOnlineTrackToSongbook(ytTrack, {
      syncOffsetMs: 350,
    });
    expect(saved.songCode).toMatch(/^\d{5}$/);
    expect(saved.songCode).not.toBe('90000');
    expect(saved.syncOffsetMs).toBe(350);
    expect(useLibraryStore.getState().tracks.some((t) => t.id === ytTrack.id)).toBe(true);
  });

  it('automatically starts a newly queued song after the previous song has ended', async () => {
    const first: Track = {
      id: 'local-first',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'First Song',
      artist: 'Artist A',
      durationMs: 180000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1000,
    };
    const second: Track = {
      id: 'yt:nextSong123',
      songCode: '',
      sourceType: 'youtube-pip',
      youtubeVideoId: 'nextSong123',
      title: 'Second Song',
      artist: 'Artist B',
      durationMs: 190000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 2000,
    };

    await useQueueStore.getState().playNow(first);

    // Simulate track ending with an empty queue
    const listeners = (playbackController as unknown as { endedListeners: Set<() => void> })
      .endedListeners;
    for (const cb of listeners) {
      cb();
    }
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().status).toBe('ended');
    expect(useQueueStore.getState().currentQueueId).toBeNull();

    // Now enqueue a new song after the previous song ended — it should auto-start!
    useQueueStore.getState().enqueue(second);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(usePlayerStore.getState().activeTrack?.id).toBe('yt:nextSong123');
    expect(useQueueStore.getState().currentQueueId).not.toBeNull();
  });
});
