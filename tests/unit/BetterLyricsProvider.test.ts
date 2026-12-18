import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BiniLyricsProvider,
  BetterLyricsProvider,
  parseLyricsPlusJson,
  UnisonProvider,
  type LyricsPlusResponsePayload,
} from '@/core/lyrics/BetterLyricsProvider';
import { LrclibProvider } from '@/core/lyrics/LrclibProvider';
import { LyricsService } from '@/core/lyrics/LyricsService';
import { ProxyLyricsProvider } from '@/core/lyrics/ProxyLyricsProvider';
import { parseLrc } from '@/core/lyrics/lrcParser';
import { buildSweepWords } from '@/core/lyrics/sweepTiming';
import { parseTtml, parseTtmlTimestampMs } from '@/core/lyrics/ttmlParser';
import { storageRepository } from '@/core/storage/StorageRepository';
import type { Track } from '@/types/track';

const SAMPLE_TTML = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Word">
  <body dur="3:19.000">
    <div>
      <p begin="00:05.000" end="00:08.200">
        <span begin="00:05.000" end="00:05.600">Ly</span><span begin="00:05.600" end="00:06.100">ing</span>
        <span begin="00:06.200" end="00:07.000">beside</span>
        <span begin="00:07.100" end="00:08.200">you</span>
        <span ttm:role="x-bg" begin="00:07.500" end="00:08.100">(ooh)</span>
      </p>
      <p begin="00:09.000" end="00:12.000">
        <span begin="00:09.000" end="00:10.000">Here</span>
        <span begin="00:10.000" end="00:11.000">in</span>
        <span begin="00:11.000" dur="1.0s">the dark</span>
      </p>
    </div>
  </body>
</tt>`;

const LINE_ONLY_TTML = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml">
  <body><div><p begin="00:10.000" end="00:14.000">Plain line timing</p></div></body>
</tt>`;

const SAMPLE_LYRICSPLUS_PAYLOAD: LyricsPlusResponsePayload = {
  type: 'Word',
  metadata: {
    source: 'Apple',
    title: 'Pantropiko',
    artist: 'BINI',
    album: 'Talaarawan - EP',
    totalDuration: '3:45.466',
  },
  lyrics: [
    {
      time: 10282,
      duration: 4776,
      text: "Ikaw ay nasilayan sa 'di inakalang panahon",
      syllabus: [
        { time: 10282, duration: 493, text: 'Ikaw ' },
        { time: 10775, duration: 298, text: 'ay ' },
        { time: 11073, duration: 611, text: 'nasi' },
        { time: 11684, duration: 544, text: 'la' },
        { time: 12228, duration: 713, text: 'yan ' },
        { time: 12941, duration: 338, text: 'sa ' },
        { time: 13279, duration: 424, text: "'di " },
        { time: 13703, duration: 532, text: 'inakalang ' },
        { time: 14235, duration: 823, text: 'panahon' },
        { time: 14900, duration: 150, text: '(ooh)', isBackground: true },
      ],
    },
  ],
};

function makeTrack(overrides?: Partial<Track>): Track {
  return {
    id: 'yt:open-arms',
    songCode: '90001',
    sourceType: 'youtube-pip',
    youtubeVideoId: 'open-arms',
    title: 'Open Arms - Journey (Instrumental)',
    artist: 'Karaoke Channel',
    durationMs: 199000,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('parseTtml, LyricsPlus JSON, BetterLyricsProvider & UnisonProvider', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await storageRepository.clearAllData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses TTML timestamps, body/span dur attributes, and syllable spans while skipping x-bg vocals', () => {
    expect(parseTtmlTimestampMs('01:02:03.450')).toBe(3723450);
    expect(parseTtmlTimestampMs('00:05.600')).toBe(5600);
    expect(parseTtmlTimestampMs('12.5s')).toBe(12500);
    expect(parseTtmlTimestampMs('750ms')).toBe(750);
    expect(parseTtmlTimestampMs('bad')).toBeNull();

    const doc = parseTtml(SAMPLE_TTML, { title: 'Open Arms', artist: 'Journey' });
    expect(doc).not.toBeNull();
    expect(doc?.isSynced).toBe(true);
    expect(doc?.source).toBe('better-lyrics');
    expect(doc?.durationSec).toBe(199);
    expect(doc?.lines).toHaveLength(2);

    const first = doc!.lines[0]!;
    expect(first.text).toBe('Lying beside you');
    expect(first.timeMs).toBe(5000);
    expect(first.endTimeMs).toBe(8200);
    expect(first.words).toHaveLength(4);
    expect(first.words![0]).toMatchObject({ text: 'Ly', timeMs: 5000, endTimeMs: 5600, joinNext: true });
    expect(first.words![1]).toMatchObject({ text: 'ing', timeMs: 5600, endTimeMs: 6100 });
    expect(first.words![1]!.joinNext).toBeUndefined();

    // Verify span dur attribute resolution
    const second = doc!.lines[1]!;
    expect(second.words?.[2]).toMatchObject({ text: 'the dark', timeMs: 11000, endTimeMs: 12000 });

    const sweep = buildSweepWords(first, doc!.lines[1]!.timeMs);
    expect(sweep[0]).toMatchObject({ text: 'Ly', startMs: 5000, endMs: 5600, joinNext: true });
    expect(sweep[2]).toMatchObject({ text: 'beside', startMs: 6200, endMs: 7000 });
  });

  it('parses LyricsPlus/KPOE JSON syllabus arrays with trailing-space joinNext and filters background vocals', () => {
    const parsed = parseLyricsPlusJson(SAMPLE_LYRICSPLUS_PAYLOAD, {
      title: 'Pantropiko',
      artist: 'BINI',
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.durationSec).toBe(225);
    expect(parsed?.lines).toHaveLength(1);
    const words = parsed!.lines[0]!.words!;
    expect(words.map((w) => w.text)).toEqual([
      'Ikaw',
      'ay',
      'nasi',
      'la',
      'yan',
      'sa',
      "'di",
      'inakalang',
      'panahon',
    ]);
    expect(words[2]?.joinNext).toBe(true);
    expect(words[3]?.joinNext).toBe(true);
    expect(words[4]?.joinNext).toBeUndefined();
    expect(words[8]?.endTimeMs).toBe(14235 + 823);
  });

  it('resolves lrc.red TTML via Binimum first and ranks closest duration + word timing', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://lyrics-api.binimum.org/') && url.includes('track=Open+Arms')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'LINE-250',
                isrc: 'LINE250',
                track_name: 'Open Arms',
                artist_name: 'Journey',
                duration: 200,
                timing_type: 'line',
                lyricsUrl: 'https://lrc.red/s/LINE250.ttml',
              },
              {
                id: 'WORD-199',
                isrc: 'WORD199',
                track_name: 'Open Arms',
                artist_name: 'Journey',
                album_name: 'Escape',
                duration: 199,
                timing_type: 'word',
                lyricsUrl: 'https://lrc.red/s/WORD199.ttml',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://lrc.red/s/WORD199.ttml') {
        return new Response(SAMPLE_TTML, { status: 200, headers: { 'Content-Type': 'application/ttml+xml' } });
      }
      if (url === 'https://lrc.red/s/LINE250.ttml') {
        return new Response(LINE_ONLY_TTML, { status: 200, headers: { 'Content-Type': 'application/ttml+xml' } });
      }
      return new Response('', { status: 404 });
    });

    const provider = new BiniLyricsProvider({ fetchFn: fetchMock });
    const lrclibSpy = vi.fn();
    const service = new LyricsService({
      storage: storageRepository,
      biniLyrics: provider,
      unison: new UnisonProvider({ fetchFn: vi.fn(async () => new Response('', { status: 404 })) }),
      lrclib: { getExact: lrclibSpy, search: lrclibSpy } as unknown as LrclibProvider,
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const res = await service.resolveLyrics(makeTrack());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value?.source).toBe('binilyrics');
      expect(res.value?.album).toBe('Escape');
      expect(res.value?.lines[0]?.words?.length).toBe(4);
    }
    expect(lrclibSpy).not.toHaveBeenCalled();
  });

  it('upgrades line-only Binimum hits to word-synced LyricsPlus and supports free-text search', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://lyrics-api.binimum.org/?track=')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                isrc: 'LINE1',
                track_name: 'Pantropiko',
                artist_name: 'BINI',
                duration: 225,
                timing_type: 'line',
                lyricsUrl: 'https://lrc.red/s/LINE1.ttml',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://lrc.red/s/LINE1.ttml') {
        return new Response(LINE_ONLY_TTML, { status: 200 });
      }
      if (url.startsWith('https://lyricsplus.binimum.org/v2/lyrics/get')) {
        return new Response(JSON.stringify(SAMPLE_LYRICSPLUS_PAYLOAD), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://lyricsplus.binimum.org/v1/songlist/search')) {
        return new Response(
          JSON.stringify({
            results: [
              { title: 'Pantropiko', artist: 'BINI', durationMs: 225466, isrc: 'PHS032302500' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://lyrics-api.binimum.org/?isrc=PHS032302500')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                isrc: 'PHS032302500',
                track_name: 'Pantropiko',
                artist_name: 'BINI',
                duration: 225,
                timing_type: 'word',
                lyricsUrl: 'https://lrc.red/s/PHS032302500.ttml',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://lrc.red/s/PHS032302500.ttml') {
        return new Response(SAMPLE_TTML, { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    const provider = new BiniLyricsProvider({ fetchFn: fetchMock });
    const exactRes = await provider.getExact({ title: 'Pantropiko', artist: 'BINI', durationSec: 225 });
    expect(exactRes.ok).toBe(true);
    if (exactRes.ok) {
      expect(exactRes.value?.lines[0]?.words?.length).toBe(9);
    }

    // Free-text query without structured title/artist triggers v1/songlist/search
    const fuzzyRes = await provider.search('Pantropiko BINI', 225);
    expect(fuzzyRes.ok).toBe(true);
    if (fuzzyRes.ok) {
      expect(fuzzyRes.value).toHaveLength(1);
      expect(fuzzyRes.value[0]?.title).toBe('Pantropiko');
      expect(fuzzyRes.value[0]?.document.lines[0]?.words?.length).toBe(4);
    }
  });

  it('queries Unison with ?v=<videoId> and ranks word-synced candidates ahead of LRCLIB in searchCandidates', async () => {
    const unisonFetch = vi.fn<typeof fetch>(async (input) => {
      expect(String(input)).toBe('https://unison.betterlyrics.org/lyrics?v=vid-123');
      return new Response(JSON.stringify({ format: 'ttml', lyrics: SAMPLE_TTML, song: 'Open Arms', artist: 'Journey' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const unison = new UnisonProvider({ fetchFn: unisonFetch });
    const uRes = await unison.getByMetadataOrVideo({ videoId: 'vid-123', title: 'Open Arms', artist: 'Journey' });
    expect(uRes.ok).toBe(true);
    if (uRes.ok) {
      expect(uRes.value?.source).toBe('unison');
      expect(uRes.value?.lines[0]?.words?.length).toBe(4);
    }

    const blSearchDoc = parseTtml(SAMPLE_TTML, { title: 'Open Arms', artist: 'Journey', durationSec: 199 });
    const service = new LyricsService({
      storage: storageRepository,
      betterLyrics: {
        search: vi.fn(async () => ({
          ok: true as const,
          value: [
            {
              id: 'bl:word-1',
              title: 'Open Arms',
              artist: 'Journey',
              durationSec: 199,
              isSynced: true,
              source: 'better-lyrics' as const,
              document: blSearchDoc!,
            },
          ],
        })),
      } as unknown as BetterLyricsProvider,
      unison: null,
      lrclib: {
        search: vi.fn(async () => ({
          ok: true as const,
          value: [
            {
              id: 'lrc:line-1',
              title: 'Open Arms',
              artist: 'Journey',
              durationSec: 199,
              isSynced: true,
              source: 'lrclib' as const,
              document: parseLrc('[00:05.00] Lying beside you', { title: 'Open Arms', artist: 'Journey' }),
            },
          ],
        })),
      } as unknown as LrclibProvider,
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const candidatesRes = await service.searchCandidates('Journey Open Arms', 199, {
      title: 'Open Arms',
      artist: 'Journey',
    });
    expect(candidatesRes.ok).toBe(true);
    if (candidatesRes.ok) {
      expect(candidatesRes.value.map((c) => c.source)).toEqual(['better-lyrics', 'lrclib']);
    }
  });

  it('parses nested TTML x-word syllables, ELRC joinNext syllables, and upgrades line-only cached LRCLIB', async () => {
    const nestedTtml = `<?xml version="1.0" encoding="UTF-8"?>
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body><div><p begin="00:02.000" end="00:04.500">
          <span ttm:role="x-word"><span begin="00:02.000" end="00:02.400">Pan</span><span begin="00:02.400" end="00:02.800">tro</span><span begin="00:02.800" end="00:03.200">pi</span><span begin="00:03.200" end="00:03.800">ko</span></span>
          <span begin="00:03.900" end="00:04.500">na</span>
        </p></div></body>
      </tt>`;
    const parsedNested = parseTtml(nestedTtml, { title: 'Pantropiko', artist: 'BINI' });
    expect(parsedNested?.lines[0]?.text).toBe('Pantropiko na');
    expect(parsedNested?.lines[0]?.words).toHaveLength(5);
    expect(parsedNested?.lines[0]?.words?.[0]?.joinNext).toBe(true);
    expect(parsedNested?.lines[0]?.words?.[3]?.joinNext).toBeUndefined();

    const elrcDoc = parseLrc('[00:10.00]<00:10.00>Pan<00:10.25>tro<00:10.50>pi<00:10.75>ko <00:11.00>na');
    expect(elrcDoc.lines[0]?.text).toBe('Pantropiko na');
    expect(elrcDoc.lines[0]?.words?.[0]?.joinNext).toBe(true);
    expect(elrcDoc.lines[0]?.words?.[3]?.joinNext).toBeUndefined();

    const track = makeTrack({ id: 'cache-upgrade-1', title: 'Open Arms', artist: 'Journey' });
    await storageRepository.saveTrack(track);
    await storageRepository.saveLyrics({
      id: track.id,
      trackId: track.id,
      title: 'Open Arms',
      artist: 'Journey',
      isSynced: true,
      lines: [{ timeMs: 5000, text: 'Lying beside you' }],
      source: 'lrclib',
      updatedAt: 1000,
    });

    const blFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('https://lyrics-api.binimum.org/')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                isrc: 'USSM18100125',
                track_name: 'Open Arms',
                artist_name: 'Journey',
                duration: 199,
                timing_type: 'word',
                lyricsUrl: 'https://lrc.red/s/USSM18100125.ttml',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(SAMPLE_TTML, { status: 200 });
    });

    const service = new LyricsService({
      storage: storageRepository,
      betterLyrics: new BetterLyricsProvider({ fetchFn: blFetch }),
      unison: new UnisonProvider({ fetchFn: vi.fn(async () => new Response('', { status: 404 })) }),
      lrclib: new LrclibProvider({ fetchFn: vi.fn(async () => new Response('', { status: 404 })) }),
      proxy: new ProxyLyricsProvider({ baseUrl: '' }),
    });

    const upgraded = await service.resolveLyrics(track);
    expect(upgraded.ok).toBe(true);
    if (upgraded.ok) {
      expect(upgraded.value?.source).toBe('better-lyrics');
      expect(upgraded.value?.lines[0]?.words?.length).toBe(4);
    }
  });
});
