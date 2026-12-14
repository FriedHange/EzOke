export type MediaSourceType =
  | 'local-audio'
  | 'local-video'
  | 'local-midi-kar'
  | 'remote-audio'
  | 'youtube-pip'
  | 'youtube-video';

export function isYouTubeSource(sourceType: MediaSourceType): boolean {
  return sourceType === 'youtube-pip' || sourceType === 'youtube-video';
}

export function getTrackYouTubeUrl(
  track: Pick<Track, 'youtubeUrl' | 'youtubeVideoId'>,
): string | undefined {
  if (track.youtubeUrl?.trim()) {
    return track.youtubeUrl.trim();
  }
  if (track.youtubeVideoId?.trim()) {
    return `https://www.youtube.com/watch?v=${track.youtubeVideoId.trim()}`;
  }
  return undefined;
}

export function hasDisplayableSongCode(songCode?: string | null): boolean {
  if (!songCode) {
    return false;
  }
  const trimmed = songCode.trim();
  return trimmed.length > 0 && trimmed !== '90000';
}

export interface LocalTrackMetadata {
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  mimeType?: string;
}

export interface Track {
  id: string; // UUID for local tracks, or "yt:<videoId>" for YouTube
  songCode: string; // 5-digit zero-padded videoke song number ("10001"+)
  sourceType: MediaSourceType;
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  thumbnailUrl?: string;
  youtubeVideoId?: string; // Set when isYouTubeSource(sourceType)
  youtubeUrl?: string; // Canonical YouTube watch link
  catalogOrigin?: 'starter' | 'bundled' | 'user';
  localFileUri?: string; // Capacitor native URI on Android
  hasBlobInDb?: boolean; // True when stored in IndexedDB mediaBlobs (Web)
  guideVocalBlobKey?: string; // Key for Demucs guide vocal stem in mediaBlobs
  remoteAudioUrl?: string; // CORS-enabled Tier 2 non-YouTube audio stream URL
  remoteProvider?: string; // Provider label (e.g., "Self-Hosted")
  syncOffsetMs: number; // Default 0; positive = lyrics appear earlier
  lyricsId?: string; // Foreign key to LyricsDocument.id
  isFavorite: boolean;
  createdAt: number; // Unix epoch ms
  lastPlayedAt?: number;
  verifiedAt?: number; // Unix epoch ms when verified played start-to-end
}
