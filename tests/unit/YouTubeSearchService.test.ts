import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyBackingTitle,
  YouTubeSearchService,
  parseIsoDurationMs,
} from '@/core/youtube/YouTubeSearchService';

describe('parseIsoDurationMs', () => {
  it('parses ISO 8601 YouTube durations into milliseconds', () => {
    expect(parseIsoDurationMs('PT3M42S')).toBe(222000);
    expect(parseIsoDurationMs('PT1H2M3S')).toBe(3723000);
    expect(parseIsoDurationMs('PT45S')).toBe(45000);
    expect(parseIsoDurationMs('PT5M')).toBe(300000);
    expect(parseIsoDurationMs('')).toBe(0);
    expect(parseIsoDurationMs('invalid')).toBe(0);
  });
});

describe('YouTubeSearchService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns NETWORK_OFFLINE when navigator.onLine is false', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchSpy = vi.fn();
    const service = new YouTubeSearchService({ apiKey: 'test-key', fetchImpl: fetchSpy });

    const result = await service.search('Bohemian Rhapsody', { preferKaraokeSuffix: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NETWORK_OFFLINE');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns VALIDATION_ERROR when API key is missing', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const service = new YouTubeSearchService({ apiKey: '' });

    const result = await service.search('Bohemian Rhapsody');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('searches embeddable videos, strips karaoke noise + isolates song artist, defaults to youtube-pip, and caches for 10 min', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    let currentTime = 1_000_000;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/youtube/v3/search')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: { videoId: 'abc123' },
                snippet: {
                  title: 'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
                  channelTitle: 'SYNCTUNADO',
                  thumbnails: { high: { url: 'https://img.youtube.com/vi/abc123/hqdefault.jpg' } },
                },
              },
              {
                id: { videoId: 'def456' },
                snippet: {
                  title: 'Queen &amp; Hits (Karaoke)',
                  channelTitle: 'Karaoke Stage',
                  thumbnails: { high: { url: 'https://img.youtube.com/vi/def456/hqdefault.jpg' } },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/youtube/v3/videos')) {
        return new Response(
          JSON.stringify({
            items: [
              { id: 'abc123', contentDetails: { duration: 'PT4M12S' } },
              { id: 'def456', contentDetails: { duration: 'PT3M10S' } },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    const service = new YouTubeSearchService({
      apiKey: 'yt-test-key',
      fetchImpl: fetchMock as typeof fetch,
      now: () => currentTime,
    });

    const first = await service.search('Journey Open Arms', { suffixMode: 'karaoke' });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.value.fromCache).toBe(false);
      expect(first.value.queryUsed).toBe('Journey Open Arms karaoke');
      expect(first.value.items).toHaveLength(2);
      expect(first.value.items[0]).toMatchObject({
        id: 'yt:abc123',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'abc123',
        title: 'HERE I AM',
        artist: 'AIR SUPPLY',
        durationMs: 252000,
      });
      expect(first.value.items[0]?.artist).not.toContain('SYNCTUNADO');
      expect(first.value.items[1]).toMatchObject({
        id: 'yt:def456',
        sourceType: 'youtube-pip',
        title: 'Queen & Hits',
        artist: 'Unknown Artist',
      });
      expect(first.value.items[1]?.artist).not.toContain('Karaoke Stage');
    }

    const searchCallUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(searchCallUrl.searchParams.get('videoEmbeddable')).toBe('true');
    expect(searchCallUrl.searchParams.get('q')).toBe('Journey Open Arms karaoke');

    // Cache hit within 10 minutes
    currentTime += 5 * 60 * 1000;
    const second = await service.search('Journey Open Arms', { suffixMode: 'karaoke' });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.value.fromCache).toBe(true);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Cache expired after 10 minutes
    currentTime += 6 * 60 * 1000;
    const third = await service.search('Journey Open Arms', { suffixMode: 'karaoke' });
    expect(third.ok).toBe(true);
    if (third.ok) {
      expect(third.value.fromCache).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('handles API quota errors cleanly without throwing', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { code: 403, message: 'quotaExceeded' } }),
        { status: 403 },
      );
    });

    const service = new YouTubeSearchService({
      apiKey: 'yt-test-key',
      fetchImpl: fetchMock as typeof fetch,
    });

    const result = await service.search('Test');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('API_ERROR');
      expect(result.error.message).toContain('quotaExceeded');
    }
  });

  it('prioritizes instrumental and karaoke titles and filters out covers and original songs', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);

    expect(classifyBackingTitle('Open Arms - Journey (Official Music Video)')).toMatchObject({
      isBackingTrack: false,
      isCoverOrOriginal: true,
    });
    expect(classifyBackingTitle('Open Arms Acoustic Cover by Alex')).toMatchObject({
      isBackingTrack: false,
      isCoverOrOriginal: true,
    });
    expect(classifyBackingTitle('Open Arms - Journey (Instrumental)')).toMatchObject({
      isBackingTrack: true,
      isCoverOrOriginal: false,
    });
    expect(classifyBackingTitle('Open Arms (Karaoke Version)')).toMatchObject({
      isBackingTrack: true,
      isCoverOrOriginal: false,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/youtube/v3/search')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: { videoId: 'orig-1' },
                snippet: {
                  title: 'Open Arms - Journey (Official Music Video)',
                  channelTitle: 'JourneyVEVO',
                },
              },
              {
                id: { videoId: 'cov-1' },
                snippet: {
                  title: 'Open Arms Acoustic Cover by Alex',
                  channelTitle: 'Alex Music',
                },
              },
              {
                id: { videoId: 'plain-orig' },
                snippet: {
                  title: 'Journey - Open Arms',
                  channelTitle: 'Random Uploader',
                },
              },
              {
                id: { videoId: 'inst-1' },
                snippet: {
                  title: 'Open Arms - Journey (Instrumental)',
                  channelTitle: 'Backing Tracks',
                },
              },
              {
                id: { videoId: 'kar-1' },
                snippet: {
                  title: 'Open Arms - Journey (Karaoke Version)',
                  channelTitle: 'Karaoke World',
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          items: [
            { id: 'inst-1', contentDetails: { duration: 'PT3M19S' } },
            { id: 'kar-1', contentDetails: { duration: 'PT3M21S' } },
          ],
        }),
        { status: 200 },
      );
    });

    const service = new YouTubeSearchService({
      apiKey: 'yt-test-key',
      fetchImpl: fetchMock as typeof fetch,
    });

    const res = await service.search('Open Arms Journey', { suffixMode: 'instrumental' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.items.map((item) => item.youtubeVideoId)).toEqual(['inst-1', 'kar-1']);
    }

    const detailsUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(detailsUrl.searchParams.get('id')).toBe('inst-1,kar-1');
  });
});
