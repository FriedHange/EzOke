import { afterEach, describe, expect, it, vi } from 'vitest';
import { LrclibProvider, type LrclibApiRecord } from '@/core/lyrics/LrclibProvider';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LrclibProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    });
  });

  it('fetches exact match and parses synced LRC lyrics', async () => {
    const record: LrclibApiRecord = {
      id: 101,
      trackName: 'Midnight Stage',
      artistName: 'Neon Band',
      albumName: 'After Hours',
      duration: 210,
      instrumental: false,
      syncedLyrics: '[00:05.00] First synced line\n[00:10.00] Second synced line',
      plainLyrics: 'First synced line\nSecond synced line',
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(record));
    const provider = new LrclibProvider({ fetchFn: fetchMock, baseUrl: 'https://lrclib.net/api' });

    const result = await provider.getExact({
      artist: 'Neon Band',
      title: 'Midnight Stage',
      durationSec: 210.4,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('https://lrclib.net/api/get?');
    expect(calledUrl).toContain('artist_name=Neon+Band');
    expect(calledUrl).toContain('track_name=Midnight+Stage');
    expect(calledUrl).toContain('duration=210');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value?.isSynced).toBe(true);
      expect(result.value?.source).toBe('lrclib');
      expect(result.value?.lines).toHaveLength(2);
    }
  });

  it('returns ok(null) cleanly on 404 so caller can fall back to fuzzy search', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ message: 'Not found' }, 404));
    const provider = new LrclibProvider({ fetchFn: fetchMock });

    const result = await provider.getExact({
      artist: 'Unknown',
      title: 'Missing',
      durationSec: 180,
    });

    expect(result).toEqual({ ok: true, value: null });
  });

  it('ranks fuzzy search candidates preferring synced lyrics and +/-5s duration tie-breaking', async () => {
    const records: LrclibApiRecord[] = [
      {
        id: 1,
        trackName: 'Starlight',
        artistName: 'Neon',
        duration: 200,
        syncedLyrics: null,
        plainLyrics: 'Plain exact duration',
      },
      {
        id: 2,
        trackName: 'Starlight (Radio Edit)',
        artistName: 'Neon',
        duration: 170,
        syncedLyrics: '[00:01.00] Too short radio edit',
      },
      {
        id: 3,
        trackName: 'Starlight',
        artistName: 'Neon',
        duration: 203,
        syncedLyrics: '[00:01.00] Close duration synced',
      },
      {
        id: 4,
        trackName: 'Starlight',
        artistName: 'Neon',
        duration: 201,
        syncedLyrics: '[00:01.00] Closest duration synced',
      },
    ];

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(records));
    const provider = new LrclibProvider({ fetchFn: fetchMock });

    const result = await provider.search('Neon Starlight', 200);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.map((item) => item.id)).toEqual([
        'lrclib:4',
        'lrclib:3',
        'lrclib:2',
        'lrclib:1',
      ]);
      expect(result.value[0].isSynced).toBe(true);
    }
  });

  it('short-circuits immediately when navigator.onLine is false', async () => {
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      configurable: true,
    });

    const fetchMock = vi.fn<typeof fetch>();
    const provider = new LrclibProvider({ fetchFn: fetchMock });

    const exactRes = await provider.getExact({ artist: 'A', title: 'B' });
    const searchRes = await provider.search('A B');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(exactRes.ok).toBe(false);
    if (!exactRes.ok) {
      expect(exactRes.error.code).toBe('NETWORK_OFFLINE');
    }
    expect(searchRes.ok).toBe(false);
    if (!searchRes.ok) {
      expect(searchRes.error.code).toBe('NETWORK_OFFLINE');
    }
  });

  it('returns typed errors on network failure and request timeout', async () => {
    const netErrorFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('DNS failure'));
    const netProvider = new LrclibProvider({ fetchFn: netErrorFetch });
    const netRes = await netProvider.search('test');
    expect(netRes.ok).toBe(false);
    if (!netRes.ok) {
      expect(netRes.error.code).toBe('API_ERROR');
    }

    const abortFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));
    const timeoutProvider = new LrclibProvider({ fetchFn: abortFetch });
    const timeoutRes = await timeoutProvider.getExact({ artist: 'A', title: 'B' });
    expect(timeoutRes.ok).toBe(false);
    if (!timeoutRes.ok) {
      expect(timeoutRes.error.code).toBe('NETWORK_TIMEOUT');
    }
  });
});
