import { afterEach, describe, expect, it, vi } from 'vitest';
import { InternetArchiveProvider } from '@/core/audio/InternetArchiveProvider';

describe('InternetArchiveProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses { result: [...] } metadata payload and excludes podcasts/audiobooks in queries', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('advancedsearch.php')) {
        return new Response(
          JSON.stringify({
            response: {
              docs: [
                {
                  identifier: 'karaoke-classic-1',
                  title: 'Island Breeze Instrumental',
                  creator: 'Backing Band',
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      if (url.includes('/metadata/karaoke-classic-1/files')) {
        return new Response(
          JSON.stringify({
            result: [
              { name: 'track_64kb.mp3', length: '180' },
              { name: 'track.mp3', length: '03:15' },
              { name: 'track.lrc' },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    const provider = new InternetArchiveProvider({ fetchFn: fetchMock as typeof fetch });
    const res = await provider.search('Island Breeze');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toHaveLength(1);
      expect(res.value[0]).toMatchObject({
        id: 'ia:karaoke-classic-1',
        title: 'Island Breeze Instrumental',
        artist: 'Backing Band',
        durationMs: 195000,
        audioUrl: 'https://archive.org/download/karaoke-classic-1/track.mp3',
        lrcUrl: 'https://archive.org/download/karaoke-classic-1/track.lrc',
      });
    }

    const searchUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    const q = searchUrl.searchParams.get('q') ?? '';
    expect(q).toContain('NOT collection:(podcasts OR librivoxaudio)');
    expect(q).toContain('title:(Island Breeze)');
  });

  it('falls back to broader instrumental query when title query returns zero docs', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('advancedsearch.php')) {
        const q = new URL(url).searchParams.get('q') ?? '';
        if (q.startsWith('title:')) {
          return new Response(JSON.stringify({ response: { docs: [] } }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            response: {
              docs: [{ identifier: 'backing-2', title: 'Sunset Backing', creator: 'Studio' }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/metadata/backing-2/files')) {
        return new Response(
          JSON.stringify({
            result: [{ name: 'sunset.ogg', length: '125.5' }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const provider = new InternetArchiveProvider({ fetchFn: fetchMock as typeof fetch });
    const res = await provider.search('Sunset');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toHaveLength(1);
      expect(res.value[0]?.audioUrl).toBe('https://archive.org/download/backing-2/sunset.ogg');
      expect(res.value[0]?.durationMs).toBe(125500);
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
