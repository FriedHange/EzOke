export interface LyricWord {
  timeMs: number;
  endTimeMs?: number; // Exact word/syllable end timestamp (e.g., TTML or QRC)
  text: string;
  joinNext?: boolean; // True when next token is a syllable of the same word (no space)
}

export interface LyricLine {
  timeMs: number; // Start timestamp in ms
  endTimeMs?: number; // Optional explicit end timestamp
  text: string;
  words?: LyricWord[]; // Populated for Enhanced LRC (<mm:ss.xx>), QRC, or TTML word/syllable sync
}

export type LyricsSource =
  | 'local-file'
  | 'unison'
  | 'better-lyrics-portato'
  | 'better-lyrics'
  | 'binilyrics'
  | 'lrclib'
  | 'better-lyrics-legato'
  | 'proxy'
  | 'manual';

export const LYRICS_SOURCE_PRIORITY: Readonly<Record<LyricsSource, number>> = {
  'local-file': -1,
  manual: -1,
  unison: 0,
  'better-lyrics-portato': 1,
  'better-lyrics': 2,
  binilyrics: 3,
  lrclib: 4,
  'better-lyrics-legato': 5,
  proxy: 6,
};

export function isOnlineLyricsSource(source: LyricsSource): boolean {
  return source !== 'local-file' && source !== 'manual';
}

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
