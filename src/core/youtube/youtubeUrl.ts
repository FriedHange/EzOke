import { parseYouTubeSongTitle } from '@/core/lyrics/titleParser';
import { createAppError, err, ok, type AppError, type Result } from '@/types/result';
import type { Track } from '@/types/track';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const OEMBED_TIMEOUT_MS = 6000;

export interface YouTubeOEmbedMeta {
  title: string;
  author: string;
  thumbnailUrl: string;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'youtu.be') {
    const slug = parsedUrl.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_REGEX.test(slug) ? slug : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = parsedUrl.searchParams.get('v')?.trim() ?? '';
    if (VIDEO_ID_REGEX.test(vParam)) {
      return vParam;
    }

    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')
    ) {
      const candidate = segments[1] ?? '';
      return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
    }
  }

  return null;
}

export async function fetchYouTubeOEmbed(
  videoId: string,
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<YouTubeOEmbedMeta> {
  const fallback: YouTubeOEmbedMeta = {
    title: 'YouTube Track',
    author: 'YouTube',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallback;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, OEMBED_TIMEOUT_MS);

  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    const response = await fetchImpl(oembedUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      return fallback;
    }

    const data = (await response.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    return {
      title: data.title?.trim() || fallback.title,
      author: data.author_name?.trim() || fallback.author,
      thumbnailUrl: data.thumbnail_url?.trim() || fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildYouTubeTrackFromUrl(
  input: string,
  mode: 'youtube-pip' | 'youtube-video' = 'youtube-pip',
  fetchImpl?: typeof fetch,
): Promise<Result<Track, AppError>> {
  const videoId = extractYouTubeVideoId(input);
  if (!videoId) {
    return err(
      createAppError(
        'VALIDATION_ERROR',
        'Enter a valid YouTube video URL or 11-character video ID.',
      ),
    );
  }

  const meta = await fetchYouTubeOEmbed(videoId, fetchImpl);
  const parsed = parseYouTubeSongTitle(meta.title, meta.author);
  return ok({
    id: `yt:${videoId}`,
    songCode: '',
    sourceType: mode,
    youtubeVideoId: videoId,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
    title: parsed.title || meta.title,
    artist: parsed.artist || 'Unknown Artist',
    durationMs: 0,
    thumbnailUrl: meta.thumbnailUrl,
    syncOffsetMs: 0,
    isFavorite: false,
    catalogOrigin: 'user',
    createdAt: Date.now(),
  });
}
