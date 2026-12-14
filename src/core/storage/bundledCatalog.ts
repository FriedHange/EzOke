import type { TrackSummary } from '@/types/sync';
import type { Track } from '@/types/track';

export interface BundledCatalogPayload {
  version: string;
  generatedAt?: string;
  count: number;
  fields?: string[];
  rows: Array<[string, string, string, string, number]>;
}

export interface LoadedBundledCatalog {
  version: string;
  tracks: Track[];
}

export const BUNDLED_CATALOG_BASE_TS = 1_600_000_000_000;
const CATALOG_ENDPOINT = '/data/songbook-catalog.json';

let cachedCatalogPromise: Promise<LoadedBundledCatalog | null> | null = null;

function isValidRow(row: unknown): row is [string, string, string, string, number] {
  if (!Array.isArray(row) || row.length < 5) {
    return false;
  }
  const [songCode, videoId, title, artist, durationSec] = row;
  return (
    typeof songCode === 'string' &&
    /^\d{5,}$/.test(songCode.trim()) &&
    typeof videoId === 'string' &&
    /^[A-Za-z0-9_-]{11}$/.test(videoId.trim()) &&
    typeof title === 'string' &&
    title.trim().length > 0 &&
    typeof artist === 'string' &&
    artist.trim().length > 0 &&
    typeof durationSec === 'number' &&
    Number.isFinite(durationSec) &&
    durationSec >= 0
  );
}

export function parseBundledCatalogPayload(payload: unknown): LoadedBundledCatalog | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const obj = payload as Partial<BundledCatalogPayload>;
  if (typeof obj.version !== 'string' || !Array.isArray(obj.rows)) {
    return null;
  }

  const tracks: Track[] = [];
  for (let i = 0; i < obj.rows.length; i += 1) {
    const row = obj.rows[i];
    if (!isValidRow(row)) {
      continue;
    }
    const [rawCode, rawVideoId, rawTitle, rawArtist, durationSec] = row;
    const videoId = rawVideoId.trim();
    const songCode = rawCode.trim();
    const title = rawTitle.trim();
    const artist = rawArtist.trim();
    tracks.push({
      id: `yt:${videoId}`,
      songCode,
      sourceType: 'youtube-pip',
      youtubeVideoId: videoId,
      youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
      title,
      artist,
      durationMs: Math.round(durationSec * 1000),
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      syncOffsetMs: 0,
      isFavorite: false,
      catalogOrigin: 'bundled',
      createdAt: BUNDLED_CATALOG_BASE_TS - i,
    });
  }

  return {
    version: obj.version,
    tracks,
  };
}

export function resetBundledCatalogCache(): void {
  cachedCatalogPromise = null;
}

export async function loadBundledYouTubeCatalog(
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<LoadedBundledCatalog | null> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = (async () => {
      try {
        const res = await fetchImpl(CATALOG_ENDPOINT, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          return null;
        }
        const json: unknown = await res.json();
        return parseBundledCatalogPayload(json);
      } catch {
        return null;
      }
    })();
  }

  const result = await cachedCatalogPromise;
  if (!result) {
    cachedCatalogPromise = null;
  }
  return result;
}

export function bundledTracksToCatalogSummaries(tracks: readonly Track[]): TrackSummary[] {
  return tracks.map((track) => ({
    id: track.id,
    songCode: track.songCode,
    title: track.title,
    artist: track.artist,
    durationMs: track.durationMs,
    sourceType: track.sourceType,
    ...(track.thumbnailUrl ? { thumbnailUrl: track.thumbnailUrl } : {}),
    ...(track.youtubeVideoId ? { youtubeVideoId: track.youtubeVideoId } : {}),
  }));
}
