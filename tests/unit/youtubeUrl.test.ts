import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildYouTubeTrackFromUrl,
  extractYouTubeVideoId,
  fetchYouTubeOEmbed,
} from '@/core/youtube/youtubeUrl';

describe('youtubeUrl helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts 11-character video IDs from all YouTube URL forms and raw IDs', () => {
    expect(extractYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toBe(
      'dQw4w9WgXcQ',
    );
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('not-a-valid-url')).toBeNull();
  });

  it('extracts bracketed artist from noisy oEmbed title, never stores channel uploader, and defaults to youtube-pip', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          title: 'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
          author_name: 'SYNCTUNADO',
          thumbnail_url: 'https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg',
        }),
        { status: 200 },
      );
    });

    const result = await buildYouTubeTrackFromUrl(
      'https://youtu.be/AbCdEf12345',
      undefined,
      fetchMock as typeof fetch,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        id: 'yt:AbCdEf12345',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'AbCdEf12345',
        title: 'HERE I AM',
        artist: 'AIR SUPPLY',
        thumbnailUrl: 'https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg',
      });
      expect(result.value.artist).not.toContain('SYNCTUNADO');
    }
  });

  it('falls back to Unknown Artist when no artist can be isolated or oEmbed is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const meta = await fetchYouTubeOEmbed('AbCdEf12345');
    expect(meta).toEqual({
      title: 'YouTube Track',
      author: 'YouTube',
      thumbnailUrl: 'https://i.ytimg.com/vi/AbCdEf12345/hqdefault.jpg',
    });

    const trackRes = await buildYouTubeTrackFromUrl('AbCdEf12345');
    expect(trackRes.ok).toBe(true);
    if (trackRes.ok) {
      expect(trackRes.value.artist).toBe('Unknown Artist');
    }

    const bad = await buildYouTubeTrackFromUrl('invalid', 'youtube-video');
    expect(bad.ok).toBe(false);
  });
});
