import { parseYouTubeSongTitle } from '@/core/lyrics/titleParser';
import { isYouTubeSource, type Track } from '@/types/track';

const PLACEHOLDER_ARTISTS = new Set(['', 'unknown artist', 'youtube', 'local file']);

export function cleanDisplayArtist(artist: string | undefined | null): string {
  const trimmed = (artist ?? '').trim();
  return PLACEHOLDER_ARTISTS.has(trimmed.toLowerCase()) ? '' : trimmed;
}

/**
 * Clean song title + artist for stage UI and lyric search prefill.
 * YouTube tracks are re-parsed so legacy raw titles ("Song [ARTIST] Karaoke | Minus One")
 * still display cleanly; placeholder artists ("Unknown Artist", "YouTube") become ''.
 */
export function getDisplaySongMeta(track: Pick<Track, 'title' | 'artist' | 'sourceType'>): {
  title: string;
  artist: string;
} {
  if (!isYouTubeSource(track.sourceType)) {
    return { title: track.title, artist: cleanDisplayArtist(track.artist) };
  }
  const parsed = parseYouTubeSongTitle(track.title, track.artist);
  return {
    title: parsed.title || track.title,
    artist: cleanDisplayArtist(parsed.artist || track.artist),
  };
}
