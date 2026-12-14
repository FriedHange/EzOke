export interface LyricWord {
  timeMs: number;
  endTimeMs?: number; // Exact word/syllable end timestamp (e.g., Better Lyrics TTML)
  text: string;
  joinNext?: boolean; // True when next token is a syllable of the same word (no space)
}

export interface LyricLine {
  timeMs: number; // Start timestamp in ms
  endTimeMs?: number; // Optional explicit end timestamp
  text: string;
  words?: LyricWord[]; // Populated for Enhanced LRC (<mm:ss.xx>) or TTML word/syllable sync
}

export type LyricsSource =
  | 'local-file'
  | 'better-lyrics'
  | 'unison'
  | 'lrclib'
  | 'proxy'
  | 'manual';

export interface LyricsDocument {
  id: string; // Usually matches Track.id or normalized "artist::title"
  trackId?: string;
  title: string;
  artist: string;
  album?: string;
  isSynced: boolean;
  rawLrc?: string; // Original LRC string for editing/export
  lines: LyricLine[]; // Sorted ascending by timeMs
  plainText?: string; // Fallback when isSynced === false
  durationSec?: number; // Source track duration in seconds for offset alignment
  source: LyricsSource;
  updatedAt: number;
}
